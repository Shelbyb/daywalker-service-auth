import crypto from "node:crypto";
import { SignJWT, importPKCS8, exportJWK, type KeyLike, type JWK } from "jose";
import { getJwtSecret } from "./env";

/**
 * Daywalker Auth's own Ed25519 key for signing offline leases. Set LEASE_SIGNING_PRIVATE_KEY
 * to a PKCS#8 PEM (newlines may be written as \n). In development a key is derived from
 * JWT_SECRET so it is stable across restarts; production requires the env var.
 */

const PKCS8_ED25519_PREFIX = Buffer.from("302e020100300506032b657004220420", "hex");

let cached: { privateKey: KeyLike; publicJwk: JWK; kid: string } | null = null;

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
  cached = { privateKey, publicJwk: { kty: "OKP", crv: "Ed25519", x: publicJwk.x, kid, alg: "EdDSA", use: "sig" }, kid };
  return cached;
}

export async function getLeaseJwks(): Promise<{ keys: JWK[] }> {
  return { keys: [(await load()).publicJwk] };
}

export interface LeaseService {
  slug: string;
  limits: { perMinute: number; perHour: number };
  features: Record<string, boolean>;
}

export interface LeaseClaims {
  /** The API token the lease was issued for. */
  sub: string;
  /** Every service the token covers and may use right now; the first is the token's primary one. */
  services: LeaseService[];
  keyId: string;
  /** The domain the signing key is registered for. */
  domain: string;
  ttlSeconds: number;
}

export const LEASE_ISSUER = "https://auth.daywalker.dev";

/**
 * Claims in the signed lease:
 *  - `services`: every service slug the token covers (and may use); `aud` carries the same list so any
 *    standard JWT library checks "is this lease for my service" with its own slug as the audience;
 *  - `service`, `limits`, `features`: the first service, for verifiers written before multi-service tokens;
 *  - `service_limits` / `service_features`: the limits and feature flags of each listed service, by slug.
 */
export async function issueLease(c: LeaseClaims): Promise<{ jwt: string; expiresAt: number }> {
  const { privateKey, kid } = await load();
  const exp = Math.floor(Date.now() / 1000) + c.ttlSeconds;
  const slugs = c.services.map((s) => s.slug);
  const primary = c.services[0];
  const jwt = await new SignJWT({
    service: primary.slug,
    services: slugs,
    key_id: c.keyId,
    domain: c.domain,
    limits: primary.limits,
    features: primary.features,
    service_limits: Object.fromEntries(c.services.map((s) => [s.slug, s.limits])),
    service_features: Object.fromEntries(c.services.map((s) => [s.slug, s.features])),
  })
    .setProtectedHeader({ alg: "EdDSA", kid, typ: "JWT" })
    .setIssuer(LEASE_ISSUER)
    .setSubject(c.sub)
    .setAudience(slugs)
    .setIssuedAt()
    .setExpirationTime(exp)
    .sign(privateKey);
  return { jwt, expiresAt: exp };
}
