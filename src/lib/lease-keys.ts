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

export interface LeaseClaims {
  sub: string;
  serviceSlug: string;
  keyId: string;
  limits: { perMinute: number; perHour: number };
  features: Record<string, boolean>;
  ttlSeconds: number;
}

export const LEASE_ISSUER = "https://auth.daywalker.dev";

export async function issueLease(c: LeaseClaims): Promise<{ jwt: string; expiresAt: number }> {
  const { privateKey, kid } = await load();
  const exp = Math.floor(Date.now() / 1000) + c.ttlSeconds;
  const jwt = await new SignJWT({ service: c.serviceSlug, key_id: c.keyId, limits: c.limits, features: c.features })
    .setProtectedHeader({ alg: "EdDSA", kid, typ: "JWT" })
    .setIssuer(LEASE_ISSUER)
    .setSubject(c.sub)
    .setIssuedAt()
    .setExpirationTime(exp)
    .sign(privateKey);
  return { jwt, expiresAt: exp };
}
