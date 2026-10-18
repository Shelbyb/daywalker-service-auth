import crypto from "node:crypto";
import { valkey, getIsValkeyConnected } from "./valkey";
import { dataStore } from "./data-store";
import { hashToken } from "./token";
import { resolveSigningKey } from "./signing-keys";
import { tokenServiceIds } from "./token-services";

/**
 * Inbound service-to-service request verification: RFC 9421 (HTTP Message Signatures) with
 * Ed25519, plus RFC 9530 (Content-Digest) for the body. Keys come only from Valkey / the
 * database (pushed via POST /api/v1/keys/register); nothing is ever fetched from the caller.
 *
 *   Authorization:   Bearer <srv_live_...>
 *   Content-Digest:  sha-256=:<base64>:
 *   Signature-Input: sig1=("@method" "@path" "@authority" "content-digest");created=1728518400;keyid="key_1";alg="ed25519"
 *   Signature:       sig1=:<base64>:
 */

export const MAX_CLOCK_SKEW_SECONDS = 300;
const NONCE_TTL_SECONDS = 300;

export type SignatureErrorCode =
  | "MISSING_AUTHORIZATION"
  | "INVALID_API_KEY"
  | "MISSING_SIGNATURE"
  | "MALFORMED_SIGNATURE"
  | "UNSUPPORTED_ALGORITHM"
  | "STALE_SIGNATURE"
  | "REPLAY_DETECTED"
  | "DIGEST_MISMATCH"
  | "UNKNOWN_KEY"
  | "INVALID_SIGNATURE";

export type HttpSignatureResult =
  | { status: "absent" }
  | {
      status: "valid";
      /** The signing API key's primary service (where its public keys are registered). */
      serviceId: string;
      /** Every service the signing API key covers, primary first. */
      serviceIds: string[];
      tokenId: string;
      apiKeyHash: string;
      keyId: string;
      domain: string;
    }
  | { status: "invalid"; httpStatus: number; code: SignatureErrorCode; message: string };

const fail = (httpStatus: number, code: SignatureErrorCode, message: string): HttpSignatureResult => ({
  status: "invalid",
  httpStatus,
  code,
  message,
});

export function contentDigest(body: Buffer | string): string {
  return `sha-256=:${crypto.createHash("sha256").update(body).digest("base64")}:`;
}

interface ParsedInput {
  label: string;
  components: string[];
  params: Record<string, string | number>;
  /** Everything after `label=`: the inner list and parameters, verbatim. */
  rawParams: string;
}

/** Parse a single-member Signature-Input dictionary (RFC 9421 §4.1). */
export function parseSignatureInput(header: string): ParsedInput | null {
  const m = header.trim().match(/^([A-Za-z*][A-Za-z0-9_\-.*]*)=(\(([^)]*)\)((?:;[A-Za-z*][A-Za-z0-9_\-.*]*(?:=(?:"[^"]*"|[^;\s,]+))?)*))$/);
  if (!m) return null;
  const components: string[] = [];
  for (const c of m[3].trim().split(/\s+/).filter(Boolean)) {
    const q = c.match(/^"([^"]+)"$/);
    if (!q) return null;
    components.push(q[1]);
  }
  const params: Record<string, string | number> = {};
  for (const p of m[4].split(";").filter(Boolean)) {
    const [k, ...rest] = p.split("=");
    const v = rest.join("=");
    params[k] = /^".*"$/.test(v) ? v.slice(1, -1) : /^-?\d+$/.test(v) ? Number(v) : v;
  }
  return { label: m[1], components, params, rawParams: m[2] };
}

function parseSignature(header: string, label: string): Buffer | null {
  for (const part of header.split(",")) {
    const m = part.trim().match(/^([^=]+)=:([A-Za-z0-9+/=_-]+):$/);
    if (m && m[1] === label) return Buffer.from(m[2], "base64");
  }
  return null;
}

const memoryNonces = new Map<string, number>();

/** SET daywalker:nonce:{signature_hash} 1 EX 300 NX. False when already used. */
async function claimSignature(signatureHash: string): Promise<boolean> {
  const key = `daywalker:nonce:${signatureHash}`;
  if (getIsValkeyConnected()) {
    try {
      return (await valkey.set(key, "1", "EX", NONCE_TTL_SECONDS, "NX")) === "OK";
    } catch {
      // fall back to memory
    }
  }
  const now = Date.now();
  if (memoryNonces.size > 50_000) {
    for (const [k, exp] of memoryNonces) if (exp < now) memoryNonces.delete(k);
  }
  const existing = memoryNonces.get(key);
  if (existing && existing > now) return false;
  memoryNonces.set(key, now + NONCE_TTL_SECONDS * 1000);
  return true;
}

function authorityOf(request: Request): string {
  return (request.headers.get("host") || new URL(request.url).host).toLowerCase();
}

/** The RFC 9421 §2.5 signature base for the covered components. */
export function buildSignatureBase(request: Request, parsed: ParsedInput): string | null {
  const url = new URL(request.url);
  const lines: string[] = [];
  for (const c of parsed.components) {
    let value: string | null;
    switch (c) {
      case "@method":
        value = request.method.toUpperCase();
        break;
      case "@path":
        value = url.pathname;
        break;
      case "@authority":
        value = authorityOf(request);
        break;
      case "@query":
        value = url.search || "?";
        break;
      default:
        if (c.startsWith("@")) return null;
        value = request.headers.get(c)?.trim() ?? null;
    }
    if (value === null) return null;
    lines.push(`"${c}": ${value}`);
  }
  lines.push(`"@signature-params": ${parsed.rawParams}`);
  return lines.join("\n");
}

/**
 * Verify an RFC 9421 signed request. `absent` means no Signature-Input/Signature headers
 * were sent; every other failure comes back with an HTTP status and a stable error code.
 */
export async function verifyHttpSignature(request: Request, rawBody: Buffer | string): Promise<HttpSignatureResult> {
  const inputHeader = request.headers.get("signature-input");
  const signatureHeader = request.headers.get("signature");
  if (!inputHeader && !signatureHeader) return { status: "absent" };
  if (!inputHeader || !signatureHeader) {
    return fail(401, "MISSING_SIGNATURE", "Both Signature-Input and Signature headers are required");
  }

  const auth = request.headers.get("authorization") || "";
  if (!/^bearer /i.test(auth)) return fail(401, "MISSING_AUTHORIZATION", "Authorization: Bearer <API key> is required");
  const apiKey = auth.slice(7).trim();
  const apiKeyHash = hashToken(apiKey);
  const token = apiKey ? await dataStore.findTokenByHash(apiKeyHash) : null;
  if (!token || token.status !== "ACTIVE" || (token.expiresAt && new Date(token.expiresAt).getTime() < Date.now())) {
    return fail(401, "INVALID_API_KEY", "API key is invalid, revoked, or expired");
  }

  const parsed = parseSignatureInput(inputHeader);
  if (!parsed) return fail(401, "MALFORMED_SIGNATURE", "Signature-Input is malformed");
  const { keyid, alg, created } = parsed.params;
  if (typeof keyid !== "string" || !keyid || typeof created !== "number") {
    return fail(401, "MALFORMED_SIGNATURE", "Signature-Input must include keyid and created");
  }
  if (alg !== "ed25519") return fail(401, "UNSUPPORTED_ALGORITHM", 'Signature-Input alg must be "ed25519"');

  for (const required of ["@method", "@path", "@authority"]) {
    if (!parsed.components.includes(required)) {
      return fail(401, "MALFORMED_SIGNATURE", `Signature-Input must cover "${required}"`);
    }
  }
  const hasBody = (typeof rawBody === "string" ? Buffer.byteLength(rawBody) : rawBody.length) > 0;
  if (hasBody && !parsed.components.includes("content-digest")) {
    return fail(401, "MALFORMED_SIGNATURE", 'Requests with a body must cover "content-digest"');
  }

  if (Math.abs(Date.now() / 1000 - created) > MAX_CLOCK_SKEW_SECONDS) {
    return fail(401, "STALE_SIGNATURE", `created must be within ${MAX_CLOCK_SKEW_SECONDS} seconds of the server clock`);
  }

  const signature = parseSignature(signatureHeader, parsed.label);
  if (!signature || signature.length !== 64) {
    return fail(401, "MALFORMED_SIGNATURE", "Signature must be a base64 Ed25519 signature for the Signature-Input label");
  }

  if (hasBody) {
    const header = request.headers.get("content-digest")?.trim();
    if (!header) return fail(400, "DIGEST_MISMATCH", "Content-Digest header is required when the request has a body");
    const expected = Buffer.from(contentDigest(rawBody));
    const given = Buffer.from(header);
    if (expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) {
      return fail(400, "DIGEST_MISMATCH", "Content-Digest does not match the request body");
    }
  }

  const key = await resolveSigningKey(token.serviceId, keyid);
  if (!key) return fail(401, "UNKNOWN_KEY", `No active key '${keyid}' is registered for this service`);

  const base = buildSignatureBase(request, parsed);
  if (base === null) return fail(401, "MALFORMED_SIGNATURE", "Signature-Input covers a component the request doesn't have");
  if (!crypto.verify(null, Buffer.from(base, "utf8"), key.publicKey, signature)) {
    return fail(401, "INVALID_SIGNATURE", "Signature verification failed");
  }

  // Burn the signature only once it is genuine, so junk can't block real requests
  const signatureHash = crypto.createHash("sha256").update(signature).digest("hex");
  if (!(await claimSignature(signatureHash))) return fail(401, "REPLAY_DETECTED", "Replay detected: this signature was already used");

  return { status: "valid", serviceId: token.serviceId, serviceIds: tokenServiceIds(token), tokenId: token.id, apiKeyHash, keyId: keyid, domain: key.domain };
}
