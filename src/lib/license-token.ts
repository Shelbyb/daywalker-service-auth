import crypto from "node:crypto";
import { SignJWT, jwtVerify, createLocalJWKSet, importJWK, type JWK, type JWTPayload } from "jose";

/**
 * License tokens: signed with Ed25519 (EdDSA) and checkable offline with the published public keys.
 * See docs/licensing.md. Only EdDSA is accepted, so the token's own algorithm header can't pick another.
 */

export const LICENSE_ISSUER = "https://auth.daywalker.dev";
export const LICENSE_AUDIENCE = "daywalker-license";
export const LICENSE_CLOCK_TOLERANCE_SECONDS = 60;

export type LicenseType = "paid" | "trial" | "free";

export interface LicenseEntitlementClaim {
  id: string; // application UUID
  name: string;
  exp: number; // unix seconds
  features: string[];
}

export interface LicenseClaims extends JWTPayload {
  lic: { type: LicenseType; buyer: string };
  apps: LicenseEntitlementClaim[];
}

export interface LicenseSigningKey {
  kid: string;
  /** "active" signs new tokens. "verify" only checks tokens that are still in circulation. */
  status: "active" | "verify";
  privateJwk: JWK & { d: string };
}

// ---------------------------------------------------------------------------
// Keys
// ---------------------------------------------------------------------------

let keysOverride: LicenseSigningKey[] | null = null;

/** Keys come from LICENSE_SIGNING_KEYS (JSON), loaded from Secrets Manager in deployed environments. */
export function loadSigningKeys(): LicenseSigningKey[] {
  if (keysOverride) return keysOverride;
  const raw = process.env.LICENSE_SIGNING_KEYS;
  if (!raw) throw new Error("LICENSE_SIGNING_KEYS is not set");
  const parsed = JSON.parse(raw) as LicenseSigningKey[];
  validateKeySet(parsed);
  return parsed;
}

export function setSigningKeysForTests(keys: LicenseSigningKey[] | null): void {
  if (keys) validateKeySet(keys);
  keysOverride = keys;
}

/** Exactly one active key, every key an Ed25519 private JWK with a unique kid. */
export function validateKeySet(keys: LicenseSigningKey[]): void {
  if (!Array.isArray(keys) || keys.length === 0) throw new Error("no license signing keys");
  const kids = new Set<string>();
  for (const k of keys) {
    if (!/^[A-Za-z0-9._-]{1,64}$/.test(k.kid)) throw new Error("invalid kid");
    if (kids.has(k.kid)) throw new Error("duplicate kid");
    kids.add(k.kid);
    if (k.privateJwk?.kty !== "OKP" || k.privateJwk?.crv !== "Ed25519" || !k.privateJwk.d || !k.privateJwk.x) {
      throw new Error(`key ${k.kid} is not an Ed25519 private JWK`);
    }
  }
  if (keys.filter((k) => k.status === "active").length !== 1) throw new Error("exactly one key must be active");
}

/** The public half of each key, for the JWKS. Verify-only keys are included until they retire. */
export function publicJwks(keys: LicenseSigningKey[] = loadSigningKeys()): { keys: JWK[] } {
  return {
    keys: keys.map((k) => {
      const publicKey = crypto.createPublicKey({ key: k.privateJwk as crypto.JsonWebKey, format: "jwk" });
      const jwk = publicKey.export({ format: "jwk" }) as JWK;
      return { kty: "OKP", crv: "Ed25519", x: jwk.x, kid: k.kid, alg: "EdDSA", use: "sig" };
    }),
  };
}

// ---------------------------------------------------------------------------
// Issuing
// ---------------------------------------------------------------------------

export interface IssueInput {
  licenseId: string;
  type: LicenseType;
  buyerId: string;
  apps: LicenseEntitlementClaim[];
  jti?: string;
  now?: Date;
}

/**
 * Signs a license token. Its `exp` is the earliest application expiry, so an offline device stops
 * accepting it when the first application's entitlement ends.
 */
export async function issueLicenseToken(input: IssueInput, keys: LicenseSigningKey[] = loadSigningKeys()): Promise<string> {
  const now = Math.floor((input.now ?? new Date()).getTime() / 1000);
  if (input.apps.length === 0) throw new Error("a license needs at least one application");
  const exp = Math.min(...input.apps.map((a) => a.exp));
  if (exp <= now) throw new Error("every entitlement has already expired");

  const active = keys.find((k) => k.status === "active");
  if (!active) throw new Error("no active license signing key");
  const key = await importJWK(active.privateJwk, "EdDSA");

  return new SignJWT({ lic: { type: input.type, buyer: input.buyerId }, apps: input.apps } as JWTPayload)
    .setProtectedHeader({ alg: "EdDSA", kid: active.kid, typ: "JWT" })
    .setIssuer(LICENSE_ISSUER)
    .setAudience(LICENSE_AUDIENCE)
    .setSubject(input.licenseId)
    .setJti(input.jti ?? crypto.randomUUID())
    .setIssuedAt(now)
    .setNotBefore(now)
    .setExpirationTime(exp)
    .sign(key);
}

// ---------------------------------------------------------------------------
// Verifying
// ---------------------------------------------------------------------------

export type LicenseCheck =
  | { ok: true; claims: LicenseClaims }
  | { ok: false; reason: "malformed" | "unknown-key" | "bad-signature" | "wrong-issuer" | "wrong-audience" | "expired" | "not-yet-valid" };

/** Verifies signature, issuer, audience, algorithm and time. Doesn't check devices or revocation (that needs the database). */
export async function verifyLicenseToken(
  token: string,
  options: { now?: Date; keys?: LicenseSigningKey[] } = {}
): Promise<LicenseCheck> {
  let header: { kid?: string; alg?: string };
  try {
    header = JSON.parse(Buffer.from(token.split(".")[0] ?? "", "base64url").toString("utf8"));
  } catch {
    return { ok: false, reason: "malformed" };
  }
  if (header.alg !== "EdDSA" || typeof header.kid !== "string") return { ok: false, reason: "malformed" };

  const keys = options.keys ?? loadSigningKeys();
  if (!keys.some((k) => k.kid === header.kid)) return { ok: false, reason: "unknown-key" };
  const jwks = createLocalJWKSet(publicJwks(keys));
  const currentTime = Math.floor((options.now ?? new Date()).getTime() / 1000);

  try {
    const { payload } = await jwtVerify(token, jwks, {
      issuer: LICENSE_ISSUER,
      audience: LICENSE_AUDIENCE,
      algorithms: ["EdDSA"],
      clockTolerance: LICENSE_CLOCK_TOLERANCE_SECONDS,
      currentDate: new Date(currentTime * 1000),
    });
    return { ok: true, claims: payload as LicenseClaims };
  } catch (err) {
    const code = (err as { code?: string }).code;
    if (code === "ERR_JWT_EXPIRED") return { ok: false, reason: "expired" };
    if (code === "ERR_JWT_NOT_BEFORE") return { ok: false, reason: "not-yet-valid" };
    if (code === "ERR_JWT_CLAIM_VALIDATION_FAILED") {
      const claim = (err as { claim?: string }).claim;
      if (claim === "nbf") return { ok: false, reason: "not-yet-valid" };
      if (claim === "aud") return { ok: false, reason: "wrong-audience" };
      return { ok: false, reason: "wrong-issuer" };
    }
    if (code === "ERR_JWS_SIGNATURE_VERIFICATION_FAILED") return { ok: false, reason: "bad-signature" };
    return { ok: false, reason: "malformed" };
  }
}

/** The entitlement for one application, if it is still in date at `now`. */
export function entitlementFor(claims: LicenseClaims, applicationId: string, now: Date = new Date()) {
  const nowSeconds = Math.floor(now.getTime() / 1000);
  const app = claims.apps.find((a) => a.id === applicationId);
  if (!app || app.exp <= nowSeconds) return null;
  return app;
}
