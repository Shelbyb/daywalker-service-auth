import crypto, { type KeyObject } from "node:crypto";
import { contentDigest } from "@/lib/http-signature";

export const VALIDATE_URL = "https://auth.daywalker.dev/api/v1/tokens/validate";

export function makeSigningKey(kid = "k1") {
  const { privateKey, publicKey } = crypto.generateKeyPairSync("ed25519");
  const { x } = publicKey.export({ format: "jwk" }) as { x: string };
  return { privateKey, jwk: { kty: "OKP", crv: "Ed25519", x, kid } };
}

/** Build an RFC 9421 / RFC 9530 signed POST the way the SDK does. */
export function signedRequest(
  privateKey: KeyObject,
  opts: {
    kid: string;
    body: string;
    bearer: string;
    url?: string;
    created?: number;
    alg?: string;
    tamper?: Partial<{ body: string; path: string }>;
    headers?: Record<string, string>;
  }
) {
  const url = new URL(opts.url ?? VALIDATE_URL);
  const created = opts.created ?? Math.floor(Date.now() / 1000);
  const digest = contentDigest(opts.tamper?.body ?? opts.body);
  const params = `("@method" "@path" "@authority" "content-digest");created=${created};keyid="${opts.kid}";alg="${opts.alg ?? "ed25519"}"`;
  const base = [
    `"@method": POST`,
    `"@path": ${opts.tamper?.path ?? url.pathname}`,
    `"@authority": ${url.host}`,
    `"content-digest": ${digest}`,
    `"@signature-params": ${params}`,
  ].join("\n");
  const signature = crypto.sign(null, Buffer.from(base), privateKey).toString("base64");
  return new Request(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${opts.bearer}`,
      "Content-Digest": contentDigest(opts.body),
      "Signature-Input": `sig1=${params}`,
      Signature: `sig1=:${signature}:`,
      ...opts.headers,
    },
    body: opts.body,
  });
}
