import crypto, { type KeyObject } from "node:crypto";
import dns from "node:dns";
import https from "node:https";
import net from "node:net";
import { valkey, getIsValkeyConnected } from "./valkey";
import { isValidDomain, normalizeIp } from "./caller-allowlist";

/**
 * Domain-signed requests: a header-only way for a caller hosted anywhere to prove it
 * controls a domain, without static IPs or DNS pointing at its servers.
 *
 * The caller publishes an Ed25519 public key (JWKS) at
 *   https://<domain>/.well-known/daywalker-keys.json
 * keeps the private key secret, and signs each request. Because we fetch the key from the
 * domain over HTTPS, a valid signature proves the sender is whoever controls that domain.
 *
 * Headers:
 *   X-Daywalker-Domain     domain the request is signed for (e.g. sonalyze.daywalker.dev)
 *   X-Daywalker-Key-Id     optional "kid" of the key in the JWKS
 *   X-Daywalker-Timestamp  unix seconds; must be within MAX_CLOCK_SKEW_SECONDS of ours
 *   X-Daywalker-Nonce      random, single-use (16–128 base64url chars)
 *   X-Daywalker-Signature  base64url Ed25519 signature over canonicalPayload()
 *
 * The signed payload covers the method, path, domain, timestamp, nonce, and a SHA-256 of
 * the exact request body, so a captured request can't be replayed, re-targeted, or have
 * its body (e.g. the token) swapped.
 */

export const SIGNATURE_VERSION = "daywalker-v1";
export const SIGNATURE_HEADERS = {
  domain: "x-daywalker-domain",
  keyId: "x-daywalker-key-id",
  timestamp: "x-daywalker-timestamp",
  nonce: "x-daywalker-nonce",
  signature: "x-daywalker-signature",
} as const;
export const KEYS_PATH = "/.well-known/daywalker-keys.json";
export const MAX_CLOCK_SKEW_SECONDS = 300;

const NONCE_PATTERN = /^[A-Za-z0-9_-]{16,128}$/;
const KID_PATTERN = /^[A-Za-z0-9._-]{1,64}$/;
const NONCE_TTL_SECONDS = MAX_CLOCK_SKEW_SECONDS * 2 + 60;

export interface SignedPayloadParts {
  method: string;
  path: string;
  domain: string;
  timestamp: string;
  nonce: string;
  bodySha256: string;
}

/** The exact bytes the caller signs (newline-joined, no trailing newline). */
export function canonicalPayload(p: SignedPayloadParts): string {
  return [SIGNATURE_VERSION, p.method.toUpperCase(), p.path, p.domain.toLowerCase(), p.timestamp, p.nonce, p.bodySha256].join(
    "\n"
  );
}

export function sha256Hex(body: string): string {
  return crypto.createHash("sha256").update(body, "utf8").digest("hex");
}

export type SignatureResult =
  | { status: "absent" }
  | { status: "valid"; domain: string; keyId: string | null }
  | { status: "invalid"; reason: string };

// ---------------------------------------------------------------------------
// Fetching a domain's public keys
// ---------------------------------------------------------------------------

interface DomainKey {
  kid: string | null;
  key: KeyObject;
}

const FETCH_TIMEOUT_MS = 2000;
const MAX_KEYS_BYTES = 64 * 1024;
const MAX_KEYS = 10;
const KEYS_TTL_MS = 10 * 60_000;
const MISSING_KEYS_TTL_MS = 60_000;
const MIN_REFRESH_INTERVAL_MS = 60_000;
const KEY_CACHE_MAX = 500;
const keyCache = new Map<string, { keys: DomainKey[]; expiresAt: number; fetchedAt: number }>();

// Addresses a public website can't live at. Fetching keys from these would let a caller
// make us probe our own network (SSRF).
const NON_PUBLIC = new net.BlockList();
for (const [range, prefix] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16],
  ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15],
  ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const) NON_PUBLIC.addSubnet(range, prefix, "ipv4");
for (const [range, prefix] of [
  ["::", 128], ["::1", 128], ["64:ff9b::", 96], ["100::", 64], ["2001::", 23], ["2001:db8::", 32],
  ["fc00::", 7], ["fe80::", 10], ["ff00::", 8],
] as const) NON_PUBLIC.addSubnet(range, prefix, "ipv6");

export function isPublicIp(ip: string): boolean {
  const normalized = normalizeIp(ip);
  const version = net.isIP(normalized);
  if (!version) return false;
  return !NON_PUBLIC.check(normalized, version === 4 ? "ipv4" : "ipv6");
}

/**
 * DNS lookup used for the HTTPS connection itself, so the public-IP check applies to the
 * address we actually connect to (no DNS-rebinding window between check and connect).
 */
const publicOnlyLookup: net.LookupFunction = (hostname, options, callback) => {
  dns.lookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return (callback as any)(err);
    const list = addresses as dns.LookupAddress[];
    if (list.length === 0 || list.some((a) => !isPublicIp(a.address))) {
      return (callback as any)(Object.assign(new Error(`${hostname} does not resolve to a public address`), { code: "ENOTPUBLIC" }));
    }
    if ((options as dns.LookupOptions).all) return (callback as any)(null, list);
    (callback as any)(null, list[0].address, list[0].family);
  });
};

function fetchKeysDocument(domain: string): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const req = https.get(
      {
        host: domain,
        port: 443,
        path: KEYS_PATH,
        lookup: publicOnlyLookup,
        timeout: FETCH_TIMEOUT_MS,
        headers: { accept: "application/json", "user-agent": "Daywalker-KeyFetcher/1" },
      },
      (res) => {
        // Redirects aren't followed: the keys must be served by the domain itself
        if (res.statusCode !== 200) {
          res.resume();
          return reject(new Error(`HTTP ${res.statusCode} from ${domain}${KEYS_PATH}`));
        }
        let size = 0;
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > MAX_KEYS_BYTES) {
            req.destroy(new Error("Key document too large"));
            return;
          }
          chunks.push(chunk);
        });
        res.on("end", () => {
          try {
            resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
          } catch {
            reject(new Error("Key document is not valid JSON"));
          }
        });
        res.on("error", reject);
      }
    );
    req.on("timeout", () => req.destroy(new Error("Timed out fetching keys")));
    req.on("error", reject);
  });
}

/** Parse a JWKS, keeping only well-formed Ed25519 public keys. */
export function parseKeysDocument(doc: unknown): DomainKey[] {
  const keys = (doc as { keys?: unknown })?.keys;
  if (!Array.isArray(keys)) return [];
  const out: DomainKey[] = [];
  for (const jwk of keys.slice(0, MAX_KEYS)) {
    if (!jwk || typeof jwk !== "object") continue;
    const { kty, crv, x, kid, d } = jwk as Record<string, unknown>;
    // Never accept a document that leaks a private key component
    if (kty !== "OKP" || crv !== "Ed25519" || typeof x !== "string" || d !== undefined) continue;
    try {
      const key = crypto.createPublicKey({ key: { kty, crv, x }, format: "jwk" });
      out.push({ kid: typeof kid === "string" && KID_PATTERN.test(kid) ? kid : null, key });
    } catch {
      // malformed key: skip
    }
  }
  return out;
}

let testKeys: Map<string, unknown> | null = null;
/** Test hook: serve JWKS documents from a table instead of fetching them over HTTPS. */
export function setSigningKeysForTests(table: Record<string, unknown> | null): void {
  testKeys = table ? new Map(Object.entries(table)) : null;
  keyCache.clear();
}

async function getDomainKeys(domain: string, forceRefresh = false): Promise<DomainKey[]> {
  const cached = keyCache.get(domain);
  const now = Date.now();
  if (cached && cached.expiresAt > now && !(forceRefresh && now - cached.fetchedAt >= MIN_REFRESH_INTERVAL_MS)) {
    return cached.keys;
  }

  let keys: DomainKey[] = [];
  try {
    const doc = testKeys ? testKeys.get(domain) : await fetchKeysDocument(domain);
    keys = parseKeysDocument(doc);
  } catch (err) {
    console.warn(`[Request Signature] Could not load keys for ${domain}: ${(err as Error).message}`);
  }

  if (keyCache.size >= KEY_CACHE_MAX) keyCache.clear();
  keyCache.set(domain, { keys, fetchedAt: now, expiresAt: now + (keys.length ? KEYS_TTL_MS : MISSING_KEYS_TTL_MS) });
  return keys;
}

export interface DomainKeysCheck {
  ok: boolean;
  domain: string;
  url: string;
  keyIds: (string | null)[];
  error?: string;
}

/**
 * Fetch a domain's published keys now (bypassing the cache) and report what was found, for
 * the dashboard's "Verify connection". A successful result also refreshes the cache, so
 * signed requests start verifying immediately after a deploy.
 */
export async function checkDomainKeys(domain: string): Promise<DomainKeysCheck> {
  const host = domain.trim().toLowerCase();
  const url = `https://${host}${KEYS_PATH}`;
  if (!isValidDomain(host) || !host.includes(".")) return { ok: false, domain: host, url, keyIds: [], error: "Not a valid domain name" };

  let keys: DomainKey[] = [];
  let error: string | undefined;
  try {
    const doc = testKeys ? testKeys.get(host) : await fetchKeysDocument(host);
    if (doc === undefined) throw new Error(`HTTP 404 from ${host}${KEYS_PATH}`);
    keys = parseKeysDocument(doc);
    if (keys.length === 0) error = "The document has no valid Ed25519 public keys";
  } catch (err) {
    error = (err as Error).message;
  }

  const now = Date.now();
  if (keyCache.size >= KEY_CACHE_MAX) keyCache.clear();
  keyCache.set(host, { keys, fetchedAt: now, expiresAt: now + (keys.length ? KEYS_TTL_MS : MISSING_KEYS_TTL_MS) });
  return { ok: keys.length > 0, domain: host, url, keyIds: keys.map((k) => k.kid), ...(error ? { error } : {}) };
}

// ---------------------------------------------------------------------------
// Replay protection
// ---------------------------------------------------------------------------

const memoryNonces = new Map<string, number>();

/** Record a nonce; false if it was already used. */
async function claimNonce(domain: string, nonce: string): Promise<boolean> {
  const key = `sig-nonce:${domain}:${nonce}`;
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

// ---------------------------------------------------------------------------
// Verification
// ---------------------------------------------------------------------------

function verifyWith(keys: DomainKey[], keyId: string | null, payload: Buffer, signature: Buffer): DomainKey | null {
  const candidates = keyId ? keys.filter((k) => k.kid === keyId) : keys;
  return candidates.find((k) => crypto.verify(null, payload, k.key, signature)) ?? null;
}

/**
 * Verify the X-Daywalker-* signature headers on `request`, whose raw body is `rawBody`.
 * "absent" when the request isn't signed; "invalid" (with a reason safe to return to the
 * caller) when it is signed but doesn't check out.
 */
export async function verifyRequestSignature(request: Request, rawBody: string): Promise<SignatureResult> {
  const h = (name: string) => request.headers.get(name)?.trim() || null;
  const domainHeader = h(SIGNATURE_HEADERS.domain);
  const signatureHeader = h(SIGNATURE_HEADERS.signature);
  const timestamp = h(SIGNATURE_HEADERS.timestamp);
  const nonce = h(SIGNATURE_HEADERS.nonce);
  const keyId = h(SIGNATURE_HEADERS.keyId);

  if (!domainHeader && !signatureHeader) return { status: "absent" };
  if (!domainHeader || !signatureHeader || !timestamp || !nonce) {
    return {
      status: "invalid",
      reason: "Incomplete signature: X-Daywalker-Domain, -Timestamp, -Nonce, and -Signature are all required",
    };
  }

  const domain = domainHeader.toLowerCase();
  if (!isValidDomain(domain) || !domain.includes(".")) return { status: "invalid", reason: "X-Daywalker-Domain must be a domain name" };
  if (keyId && !KID_PATTERN.test(keyId)) return { status: "invalid", reason: "X-Daywalker-Key-Id is malformed" };
  if (!NONCE_PATTERN.test(nonce)) return { status: "invalid", reason: "X-Daywalker-Nonce must be 16–128 base64url characters" };

  const ts = /^\d{1,12}$/.test(timestamp) ? Number(timestamp) : NaN;
  if (!Number.isFinite(ts) || Math.abs(Date.now() / 1000 - ts) > MAX_CLOCK_SKEW_SECONDS) {
    return { status: "invalid", reason: `X-Daywalker-Timestamp must be within ${MAX_CLOCK_SKEW_SECONDS} seconds of the current time` };
  }

  const signature = /^[A-Za-z0-9_-]+$/.test(signatureHeader) ? Buffer.from(signatureHeader, "base64url") : null;
  if (!signature || signature.length !== 64) return { status: "invalid", reason: "X-Daywalker-Signature must be a base64url Ed25519 signature" };

  const payload = Buffer.from(
    canonicalPayload({
      method: request.method,
      path: new URL(request.url).pathname,
      domain,
      timestamp,
      nonce,
      bodySha256: sha256Hex(rawBody),
    }),
    "utf8"
  );

  let keys = await getDomainKeys(domain);
  let matched = verifyWith(keys, keyId, payload, signature);
  if (!matched) {
    // The domain may have rotated keys since we cached them
    keys = await getDomainKeys(domain, true);
    matched = verifyWith(keys, keyId, payload, signature);
  }
  if (!matched) {
    return {
      status: "invalid",
      reason: keys.length
        ? `Signature does not match any key published at https://${domain}${KEYS_PATH}`
        : `No Ed25519 keys found at https://${domain}${KEYS_PATH}`,
    };
  }

  // Only burn the nonce once the signature is genuine, so junk requests can't block real ones
  if (!(await claimNonce(domain, nonce))) return { status: "invalid", reason: "This signed request was already used (replayed nonce)" };

  return { status: "valid", domain, keyId: matched.kid };
}
