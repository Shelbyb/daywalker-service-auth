import crypto from "node:crypto";
import prisma from "./prisma";
import { valkey, getIsValkeyConnected } from "./valkey";
import { isValidDomain, parseAllowlistEntry } from "./caller-allowlist";

export const KEY_ID_PATTERN = /^[A-Za-z0-9._-]{1,64}$/;
const CACHE_TTL_SECONDS = 86400;

export type Ed25519Jwk = Record<string, string>;

export type ParsedRegistration =
  | { ok: true; keyId: string; domain: string; publicKey: Ed25519Jwk }
  | { ok: false; code: string; message: string };

/** Validate a registration body. Rejects private key material and malformed keys. */
export function parseRegistration(body: unknown): ParsedRegistration {
  const b = (body ?? {}) as Record<string, any>;
  if (typeof b.keyId !== "string" || !KEY_ID_PATTERN.test(b.keyId)) {
    return { ok: false, code: "invalid_key_id", message: "keyId must be 1-64 chars of A-Z a-z 0-9 . _ -" };
  }
  const domain = typeof b.domain === "string" ? b.domain.trim().toLowerCase() : "";
  if (!domain || !isValidDomain(domain)) {
    return { ok: false, code: "invalid_domain", message: "domain must be a valid hostname" };
  }
  const jwk = b.publicKey;
  if (!jwk || jwk.kty !== "OKP" || jwk.crv !== "Ed25519" || typeof jwk.x !== "string" || jwk.d !== undefined) {
    return { ok: false, code: "invalid_public_key", message: "publicKey must be a public Ed25519 JWK (kty OKP, crv Ed25519, x)" };
  }
  try {
    const raw = Buffer.from(jwk.x, "base64url");
    if (raw.length !== 32) throw new Error("bad length");
    crypto.createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x: jwk.x }, format: "jwk" });
  } catch {
    return { ok: false, code: "invalid_public_key", message: "publicKey.x is not a valid Ed25519 public key" };
  }
  return { ok: true, keyId: b.keyId, domain, publicKey: { kty: "OKP", crv: "Ed25519", x: jwk.x } };
}

const cacheKey = (serviceId: string, keyId: string) => `daywalker:keys:${serviceId}:${keyId}`;

/**
 * Domain locking: when the API key's allowlist has domain/wildcard entries, the registered
 * domain must match one of them. Allowlists without domain entries don't lock the domain.
 */
export function isDomainAllowed(allowlist: string[] | null | undefined, domain: string): boolean {
  const entries = (allowlist ?? []).map((e) => parseAllowlistEntry(e));
  const domainEntries = entries.filter((e) => e.kind === "domain" || e.kind === "wildcard");
  if (domainEntries.length === 0 || entries.some((e) => e.kind === "any")) return true;
  const host = domain.toLowerCase();
  return domainEntries.some((e: any) =>
    e.kind === "domain" ? e.host === host : host.endsWith(`.${e.suffix}`)
  );
}

async function cacheKeyJwk(serviceId: string, keyId: string, domain: string, jwk: Ed25519Jwk) {
  if (!getIsValkeyConnected()) return;
  try {
    await valkey.set(cacheKey(serviceId, keyId), JSON.stringify({ ...jwk, kid: keyId, domain }), "EX", CACHE_TTL_SECONDS);
  } catch {
    // cache is best-effort
  }
}

async function invalidate(serviceId: string, keyId: string) {
  if (!getIsValkeyConnected()) return;
  try {
    await valkey.del(cacheKey(serviceId, keyId));
  } catch {
    // cache is best-effort
  }
}

/**
 * Store (or rotate) a service's public key. Existing ACTIVE keys for the same domain with other
 * ids move to ROTATING so in-flight signed requests keep verifying during the rotation window.
 */
export async function registerSigningKey(serviceId: string, reg: Extract<ParsedRegistration, { ok: true }>) {
  const [, record] = await prisma.$transaction([
    prisma.serviceSigningKey.updateMany({
      // Per domain: registering a key for one of a token's domains must not demote another domain's key
      where: { serviceId, domain: reg.domain, status: "ACTIVE", keyId: { not: reg.keyId } },
      data: { status: "ROTATING" },
    }),
    prisma.serviceSigningKey.upsert({
      where: { serviceId_keyId: { serviceId, keyId: reg.keyId } },
      create: { serviceId, keyId: reg.keyId, domain: reg.domain, publicKeyJwk: reg.publicKey, status: "ACTIVE" },
      update: { domain: reg.domain, publicKeyJwk: reg.publicKey, status: "ACTIVE", revokedAt: null },
    }),
  ]);
  await cacheKeyJwk(serviceId, reg.keyId, reg.domain, reg.publicKey);
  return record;
}

export interface ResolvedKey {
  keyId: string;
  domain: string;
  publicKey: crypto.KeyObject;
}

/** Look up a verifiable key (ACTIVE or ROTATING) from cache/DB only; never over the network. */
let testKeys: Map<string, { domain: string; jwk: Ed25519Jwk }> | null = null;
/** Test hook: serve keys from a table (keyId -> key) instead of Valkey/the database. */
export function setSigningKeysForTests(table: Record<string, { domain: string; jwk: Ed25519Jwk }> | null): void {
  testKeys = table ? new Map(Object.entries(table)) : null;
}

export async function resolveSigningKey(serviceId: string, keyId: string): Promise<ResolvedKey | null> {
  if (testKeys) {
    const t = testKeys.get(keyId);
    return t
      ? { keyId, domain: t.domain, publicKey: crypto.createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x: t.jwk.x }, format: "jwk" }) }
      : null;
  }
  const ck = cacheKey(serviceId, keyId);
  let row: { domain: string; jwk: Ed25519Jwk } | null = null;
  if (getIsValkeyConnected()) {
    try {
      const hit = await valkey.get(ck);
      if (hit) {
        const { kid: _kid, domain, ...jwk } = JSON.parse(hit);
        row = { domain: domain ?? "", jwk };
      }
    } catch {
      // fall through to DB
    }
  }
  if (!row) {
    const found = await prisma.serviceSigningKey.findFirst({
      where: { serviceId, keyId, status: { in: ["ACTIVE", "ROTATING"] } },
    });
    if (!found) return null;
    row = { domain: found.domain, jwk: found.publicKeyJwk as unknown as Ed25519Jwk };
    await cacheKeyJwk(serviceId, keyId, row.domain, row.jwk);
  }
  return {
    keyId,
    domain: row.domain,
    publicKey: crypto.createPublicKey({ key: row.jwk, format: "jwk" }),
  };
}

export async function revokeSigningKey(serviceId: string, keyId: string) {
  await prisma.serviceSigningKey.updateMany({
    where: { serviceId, keyId, status: { not: "REVOKED" } },
    data: { status: "REVOKED", revokedAt: new Date() },
  });
  await invalidate(serviceId, keyId);
}

export interface DomainKeysCheck {
  ok: boolean;
  domain: string;
  keyIds: string[];
  error?: string;
}

/** Which registered keys (ACTIVE/ROTATING) a service (or any of several) has for a domain. DB only. */
export async function listDomainKeys(serviceId: string | string[], domain: string): Promise<DomainKeysCheck> {
  const host = domain.trim().toLowerCase();
  const serviceIds = Array.isArray(serviceId) ? serviceId : [serviceId];
  const rows = await prisma.serviceSigningKey.findMany({
    where: { serviceId: { in: serviceIds }, domain: host, status: { in: ["ACTIVE", "ROTATING"] } },
    select: { keyId: true },
  });
  return {
    ok: rows.length > 0,
    domain: host,
    keyIds: Array.from(new Set(rows.map((r) => r.keyId))),
    ...(rows.length ? {} : { error: "No public key has been registered for this domain (run `npx daywalker init`)" }),
  };
}
