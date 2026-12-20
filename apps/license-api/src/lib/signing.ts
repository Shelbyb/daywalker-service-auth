import { SignJWT, importJWK, type JWK } from "jose";
import { ENTITLEMENT_TYP, type EntitlementClaims, type PublicJwks } from "@daywalker/license-tokens";
import type { Config } from "../config";

/** Signs with the active key from the environment. Private keys never leave this process. */
export async function signEntitlement(config: Config, claims: EntitlementClaims): Promise<string> {
  const active = config.signingKeys.find((k) => k.status === "active");
  if (!active) throw new Error("no active signing key");
  const key = await importJWK(active.privateJwk as unknown as JWK, "EdDSA");
  return new SignJWT(claims as unknown as Record<string, unknown>)
    .setProtectedHeader({ alg: "EdDSA", typ: ENTITLEMENT_TYP, kid: active.kid })
    .sign(key);
}

/** Public part of each key: active and verify-only. The private d value is removed. */
export function publicJwksFromConfig(config: Config): PublicJwks {
  return {
    keys: config.signingKeys.map((k) => {
      const { d: _d, p: _p, q: _q, dp: _dp, dq: _dq, qi: _qi, ...pub } = k.privateJwk;
      return { ...pub, kid: k.kid, alg: "EdDSA", use: "sig" } as unknown as JWK;
    }),
  };
}
