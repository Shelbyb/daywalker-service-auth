/**
 * Entitlement token types and verification. Public-key only: no private key, no secret key, no network.
 * Tokens are compact JWS, EdDSA (Ed25519), typ "ent+jwt". Any other alg is rejected.
 */
import { compactVerify, importJWK, type JWK, type JWTPayload } from "jose";

export const ENTITLEMENT_TYP = "ent+jwt";
export const CLOCK_SKEW_SECONDS = 60;

export type LicenseStatus = "active" | "past_due" | "canceled" | "revoked";

export interface EntitlementClaims extends JWTPayload {
  iss: string;
  aud: string; // prd_<product id>
  sub: string; // cus_<customer id>
  lic: string; // lic_<license id>
  plan: string;
  features: string[];
  epoch: number;
  iat: number;
  nbf: number;
  exp: number;
  jti: string;
  dev?: string; // dev_<device id>, desktop tokens only
}

export interface PublicJwks {
  keys: JWK[];
}

export type VerifyFailure =
  | "malformed"
  | "unknown_key"
  | "bad_signature"
  | "wrong_alg"
  | "wrong_typ"
  | "wrong_issuer"
  | "wrong_audience"
  | "not_yet_valid"
  | "expired"
  | "missing_claim";

export type VerifyResult = { ok: true; claims: EntitlementClaims } | { ok: false; reason: VerifyFailure };

export interface VerifyOptions {
  jwks: PublicJwks;
  issuer: string;
  audience: string;
  /** Desktop tokens must carry dev; web tokens must not. Omit to accept either. */
  requireDevice?: boolean;
  now?: Date;
}

const REQUIRED = ["iss", "aud", "sub", "lic", "plan", "features", "epoch", "iat", "nbf", "exp", "jti"] as const;

function decodeHeader(token: string): { alg?: string; typ?: string; kid?: string } | null {
  try {
    return JSON.parse(Buffer.from(token.split(".")[0] ?? "", "base64url").toString("utf8"));
  } catch {
    return null;
  }
}

/** Verifies the signature, algorithm, type, issuer, audience, time window (60 s skew), and device rule. */
export async function verify(token: string, options: VerifyOptions): Promise<VerifyResult> {
  if (token.split(".").length !== 3) return { ok: false, reason: "malformed" };
  const header = decodeHeader(token);
  if (!header) return { ok: false, reason: "malformed" };
  if (header.alg !== "EdDSA") return { ok: false, reason: "wrong_alg" };
  if (header.typ !== ENTITLEMENT_TYP) return { ok: false, reason: "wrong_typ" };
  if (typeof header.kid !== "string") return { ok: false, reason: "malformed" };

  const jwk = options.jwks.keys.find((k) => k.kid === header.kid);
  if (!jwk) return { ok: false, reason: "unknown_key" };
  const key = await importJWK(jwk, "EdDSA");

  let payload: EntitlementClaims;
  try {
    const verified = await compactVerify(token, key, { algorithms: ["EdDSA"] });
    payload = JSON.parse(new TextDecoder().decode(verified.payload)) as EntitlementClaims;
  } catch {
    return { ok: false, reason: "bad_signature" };
  }

  for (const claim of REQUIRED) {
    if (payload[claim] === undefined) return { ok: false, reason: "missing_claim" };
  }
  if (payload.iss !== options.issuer) return { ok: false, reason: "wrong_issuer" };
  if (payload.aud !== options.audience) return { ok: false, reason: "wrong_audience" };

  const now = Math.floor((options.now ?? new Date()).getTime() / 1000);
  if (payload.nbf > now + CLOCK_SKEW_SECONDS) return { ok: false, reason: "not_yet_valid" };
  if (payload.exp <= now - CLOCK_SKEW_SECONDS) return { ok: false, reason: "expired" };

  if (options.requireDevice === true && typeof payload.dev !== "string") return { ok: false, reason: "missing_claim" };
  if (options.requireDevice === false && payload.dev !== undefined) return { ok: false, reason: "malformed" };

  return { ok: true, claims: payload };
}
