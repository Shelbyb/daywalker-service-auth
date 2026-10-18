import crypto from "node:crypto";
import { SignJWT, generateKeyPair, exportJWK, calculateJwkThumbprint } from "jose";
import { dpopAccessTokenHash } from "@/lib/dpop";
import { getAppUrl } from "@/lib/env";

/** A DPoP client key (RFC 9449). DPoP is mandatory, so every test client needs one. */
export async function makeDpopKey(alg: "EdDSA" | "ES256" = "EdDSA") {
  const { privateKey, publicKey } = await generateKeyPair(alg, { extractable: true });
  const jwk = await exportJWK(publicKey);
  return { privateKey, jwk, alg, jkt: await calculateJwkThumbprint(jwk) };
}
export type DpopKey = Awaited<ReturnType<typeof makeDpopKey>>;

export async function dpopProof(
  key: DpopKey,
  claims: { htm: string; htu: string; ath?: string; iat?: number; jti?: string },
  header: Record<string, unknown> = {}
) {
  const { iat, ...rest } = claims;
  return new SignJWT({ ...rest })
    .setProtectedHeader({ alg: key.alg, typ: "dpop+jwt", jwk: key.jwk, ...header })
    .setIssuedAt(iat)
    .setJti(claims.jti ?? crypto.randomUUID())
    .sign(key.privateKey);
}

/** A valid proof for a POST to `path` on this server, with `ath` when presenting an access token. */
export const postProof = (key: DpopKey, path: string, accessToken?: string) =>
  dpopProof(key, { htm: "POST", htu: `${getAppUrl()}${path}`, ...(accessToken ? { ath: dpopAccessTokenHash(accessToken) } : {}) });
