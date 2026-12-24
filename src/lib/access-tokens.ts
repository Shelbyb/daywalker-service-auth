import crypto from "node:crypto";
import { SignJWT, jwtVerify, errors, importPKCS8, exportJWK, type JWK } from "jose";
import { getJwtSecret } from "./env";

/**
 * Daywalker Auth's own Ed25519 key for signing access and refresh tokens. Set LEASE_SIGNING_PRIVATE_KEY
 * to a PKCS#8 PEM (newlines may be written as \n). In development a key is derived from
 * JWT_SECRET so it is stable across restarts; production requires the env var.
 */

const PKCS8_ED25519_PREFIX = Buffer.from("302e020100300506032b657004220420", "hex");

/** jose 6 no longer exports KeyLike; importPKCS8 returns a CryptoKey or a Node KeyObject. */
type SigningKey = CryptoKey | crypto.KeyObject;

let cached: { privateKey: SigningKey; publicKey: crypto.KeyObject; publicJwk: JWK; kid: string } | null = null;

function loadPem(): string {
  const env = process.env.LEASE_SIGNING_PRIVATE_KEY;
  if (env) return env.replace(/\\n/g, "\n");
  if (process.env.NODE_ENV === "production") throw new Error("LEASE_SIGNING_PRIVATE_KEY is required in production");
  const seed = crypto.createHash("sha256").update(`daywalker-lease:${getJwtSecret()}`).digest();
  const der = Buffer.concat([PKCS8_ED25519_PREFIX, seed]);
  return `-----BEGIN PRIVATE KEY-----\n${der.toString("base64")}\n-----END PRIVATE KEY-----`;
}

async function load() {
  if (cached) return cached;
  const pem = loadPem();
  const privateKey = await importPKCS8(pem, "EdDSA");
  const { x } = crypto.createPublicKey(pem).export({ format: "jwk" }) as { x: string };
  const kid = crypto.createHash("sha256").update(x).digest("base64url").slice(0, 16);
  const publicJwk = (await exportJWK(crypto.createPublicKey(pem))) as JWK;
  cached = { privateKey, publicKey: crypto.createPublicKey(pem), publicJwk: { kty: "OKP", crv: "Ed25519", x: publicJwk.x, kid, alg: "EdDSA", use: "sig" }, kid };
  return cached;
}

export async function getJwks(): Promise<{ keys: JWK[] }> {
  return { keys: [(await load()).publicJwk] };
}

export interface GrantedService {
  slug: string;
  limits: { perMinute: number; perHour: number };
  features: Record<string, boolean>;
}

export const TOKEN_ISSUER = "https://auth.daywalker.dev";
/** Audience of refresh tokens: they are only ever presented to the token endpoint. */
export const TOKEN_ENDPOINT = `${TOKEN_ISSUER}/api/v1/oauth/token`;

/** Short-lived on purpose: 5 to 15 minutes. Clients keep working by refreshing. */
export const ACCESS_TTL_DEFAULT = 900;
export const ACCESS_TTL_MIN = 300;
export const ACCESS_TTL_MAX = 900;
/** Maximum clock drift tolerated when checking exp / nbf / iat. */
export const CLOCK_TOLERANCE_SECONDS = 30;
/** Only asymmetric EdDSA is accepted: `none` and every HMAC/RSA algorithm are rejected before the signature is checked. */
const ALLOWED_ALGORITHMS = ["EdDSA"];
/** A client-credentials session (the whole refresh-token family) ends after this, then the client re-authenticates. */
export const REFRESH_TTL = 30 * 86400;

const ACCESS_TYP = "at+jwt";
const REFRESH_TYP = "rt+jwt";

/**
 * Short-lived access token (RFC 9068 style) for a client that authenticated with its client credentials.
 *  - `services`: every service slug the credentials cover (and may use); `aud` carries the same list so any
 *    standard JWT library checks "is this token for my service" with its own slug as the audience;
 *  - `scope`: the same list, space-delimited (OAuth 2.0);
 *  - `service`, `limits`, `features`: the first service, for verifiers written before multi-service tokens;
 *  - `service_limits` / `service_features`: the limits and feature flags of each listed service, by slug.
 */
export interface AccessTokenUser {
  /** The user's public UUID (users.uuid), never the internal id. */
  id: string;
  name: string | null;
  email: string;
}

export async function issueAccessToken(c: {
  sub: string;
  /** Refresh token family (session) this access token belongs to; revoking the family kills it. */
  sid: string;
  user: AccessTokenUser;
  keyId: string;
  domain: string;
  services: GrantedService[];
  ttlSeconds: number;
  /** DPoP key thumbprint (RFC 9449 / RFC 7800 `cnf.jkt`): the token is only usable with proofs from that key. */
  jkt?: string;
}): Promise<{ jwt: string; expiresAt: number }> {
  const { privateKey, kid } = await load();
  const exp = Math.floor(Date.now() / 1000) + c.ttlSeconds;
  const slugs = c.services.map((s) => s.slug);
  const primary = c.services[0];
  const jwt = await new SignJWT({
    client_id: c.sub,
    sid: c.sid,
    ...(c.jkt ? { cnf: { jkt: c.jkt } } : {}),
    user: { id: c.user.id, name: c.user.name, email: c.user.email },
    scope: slugs.join(" "),
    service: primary.slug,
    services: slugs,
    key_id: c.keyId,
    domain: c.domain,
    limits: primary.limits,
    features: primary.features,
    service_limits: Object.fromEntries(c.services.map((s) => [s.slug, s.limits])),
    service_features: Object.fromEntries(c.services.map((s) => [s.slug, s.features])),
  })
    .setProtectedHeader({ alg: "EdDSA", kid, typ: ACCESS_TYP })
    .setIssuer(TOKEN_ISSUER)
    .setSubject(c.sub)
    .setAudience(slugs)
    .setIssuedAt()
    .setNotBefore(Math.floor(Date.now() / 1000))
    .setExpirationTime(exp)
    .setJti(crypto.randomUUID())
    .sign(privateKey);
  return { jwt, expiresAt: exp };
}

export interface AccessClaims {
  tokenId: string;
  sid: string;
  jti: string;
  keyId: string;
  domain: string;
  services: string[];
  /** Set when the token is DPoP-bound. */
  jkt?: string;
}

export type VerifiedAccessToken = { ok: true; claims: AccessClaims } | { ok: false; expired: boolean };

export async function verifyAccessToken(jwt: string): Promise<VerifiedAccessToken> {
  const { publicKey } = await load();
  try {
    const { payload } = await jwtVerify(jwt, publicKey, {
      issuer: TOKEN_ISSUER,
      algorithms: ALLOWED_ALGORITHMS,
      typ: ACCESS_TYP,
      clockTolerance: CLOCK_TOLERANCE_SECONDS,
      requiredClaims: ["exp", "iat", "jti", "sub", "aud"],
    });
    const { services, key_id: keyId, domain, sub, sid, jti } = payload as Record<string, unknown>;
    if (!sub || typeof jti !== "string" || typeof sid !== "string" || typeof keyId !== "string" || typeof domain !== "string" || !Array.isArray(services)) {
      return { ok: false, expired: false };
    }
    return { ok: true, claims: { tokenId: String(sub), sid, jti, keyId, domain, services: services.map(String), jkt: jktOf(payload.cnf) } };
  } catch (e) {
    return { ok: false, expired: e instanceof errors.JWTExpired };
  }
}

function jktOf(cnf: unknown): string | undefined {
  const jkt = cnf && typeof cnf === "object" ? (cnf as { jkt?: unknown }).jkt : undefined;
  return typeof jkt === "string" && jkt ? jkt : undefined;
}

export interface RefreshClaims {
  /** Set when the session is DPoP-bound: refreshing needs a proof from this key. */
  jkt?: string;
  tokenId: string;
  keyId: string;
  domain: string;
  /** The service slugs the session was granted (a refresh can narrow these, never widen). */
  scope: string[];
  /** Shared by every refresh token rotated out of the same client-credentials grant. */
  familyId: string;
  jti: string;
  exp: number;
}

/** Signed, audience-bound to the token endpoint, and single-use (rotated on every refresh). */
export async function issueRefreshToken(c: Omit<RefreshClaims, "jti"> & { jti: string }): Promise<{ jwt: string; jti: string }> {
  const { privateKey, kid } = await load();
  const { jti } = c;
  const jwt = await new SignJWT({ key_id: c.keyId, domain: c.domain, scope: c.scope.join(" "), fid: c.familyId, ...(c.jkt ? { cnf: { jkt: c.jkt } } : {}) })
    .setProtectedHeader({ alg: "EdDSA", kid, typ: REFRESH_TYP })
    .setIssuer(TOKEN_ISSUER)
    .setAudience(TOKEN_ENDPOINT)
    .setSubject(c.tokenId)
    .setIssuedAt()
    .setExpirationTime(c.exp)
    .setJti(jti)
    .sign(privateKey);
  return { jwt, jti };
}

export async function verifyRefreshToken(jwt: string): Promise<RefreshClaims | null> {
  const { publicKey } = await load();
  try {
    const { payload } = await jwtVerify(jwt, publicKey, {
      issuer: TOKEN_ISSUER,
      audience: TOKEN_ENDPOINT,
      algorithms: ALLOWED_ALGORITHMS,
      typ: REFRESH_TYP,
      clockTolerance: CLOCK_TOLERANCE_SECONDS,
      requiredClaims: ["exp", "iat", "jti", "sub", "aud"],
    });
    const { sub, jti, exp, key_id: keyId, domain, scope, fid } = payload as Record<string, unknown>;
    if (!sub || typeof jti !== "string" || typeof exp !== "number" || typeof keyId !== "string" || typeof domain !== "string" || typeof fid !== "string") return null;
    return {
      tokenId: String(sub),
      keyId,
      domain,
      scope: String(scope ?? "").split(" ").filter(Boolean),
      familyId: fid,
      jti,
      exp,
      jkt: jktOf(payload.cnf),
    };
  } catch {
    return null;
  }
}
