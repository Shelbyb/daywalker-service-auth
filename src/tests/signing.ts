import crypto, { type KeyObject } from "node:crypto";
import { canonicalPayload, sha256Hex } from "@/lib/request-signature";

export const VALIDATE_URL = "https://auth.daywalker.dev/api/v1/tokens/validate";

export function makeSigningKey(kid = "k1") {
  const { privateKey, publicKey } = crypto.generateKeyPairSync("ed25519");
  const { x } = publicKey.export({ format: "jwk" }) as { x: string };
  return { privateKey, jwk: { kty: "OKP", crv: "Ed25519", x, kid } };
}

/** Build a signed POST the way the dashboard's daywalker.ts snippet does. */
export function signedRequest(
  privateKey: KeyObject,
  opts: {
    domain: string;
    body: string;
    kid?: string;
    url?: string;
    timestamp?: number;
    nonce?: string;
    tamper?: Partial<{ body: string; domain: string; path: string }>;
    headers?: Record<string, string>;
  }
) {
  const url = opts.url ?? VALIDATE_URL;
  const timestamp = String(opts.timestamp ?? Math.floor(Date.now() / 1000));
  const nonce = opts.nonce ?? crypto.randomBytes(18).toString("base64url");
  const payload = canonicalPayload({
    method: "POST",
    path: opts.tamper?.path ?? new URL(url).pathname,
    domain: opts.tamper?.domain ?? opts.domain,
    timestamp,
    nonce,
    bodySha256: sha256Hex(opts.tamper?.body ?? opts.body),
  });
  return new Request(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Daywalker-Domain": opts.domain,
      ...(opts.kid ? { "X-Daywalker-Key-Id": opts.kid } : {}),
      "X-Daywalker-Timestamp": timestamp,
      "X-Daywalker-Nonce": nonce,
      "X-Daywalker-Signature": crypto.sign(null, Buffer.from(payload), privateKey).toString("base64url"),
      ...opts.headers,
    },
    body: opts.body,
  });
}
