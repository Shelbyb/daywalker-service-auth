import crypto from "node:crypto";
import prisma from "./prisma";
import { valkey, getIsValkeyConnected } from "./valkey";
import { isValidDomain, parseAllowlistEntry } from "./caller-allowlist";
import { recordAudit } from "./audit";
import { revokeFamiliesForKey } from "./refresh-families";

export const KEY_ID_PATTERN = /^[A-Za-z0-9._-]{1,64}$/;
export const INSTANCE_ID_PATTERN = /^[A-Za-z0-9_.-]{1,64}$/;
export const MAX_KEYS_PER_DOMAIN = 20;
export const ROTATION_GRACE_PERIOD_MS = 10 * 60 * 1000; // 10 minutes
const CACHE_TTL_SECONDS = 86400;

export type Ed25519Jwk = Record<string, string>;

export type ParsedRegistration =
  | {
      ok: true;
      keyId: string;
      domain: string;
      publicKey: Ed25519Jwk;
      instanceId?: string | null;
      expiresAt?: Date | null;
    }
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

  let instanceId: string | null = null;
  if (b.instanceId !== undefined && b.instanceId !== null) {
    if (typeof b.instanceId !== "string" || !INSTANCE_ID_PATTERN.test(b.instanceId)) {
      return { ok: false, code: "invalid_instance_id", message: "instanceId must be 1-64 chars of A-Z a-z 0-9 . _ -" };
    }
    instanceId = b.instanceId;
  }

  let expiresAt: Date | null = null;
  if (b.ttlSeconds !== undefined && b.ttlSeconds !== null) {
    if (typeof b.ttlSeconds !== "number" || !Number.isInteger(b.ttlSeconds) || b.ttlSeconds < 3600 || b.ttlSeconds > 2592000) {
      return { ok: false, code: "invalid_ttl_seconds", message: "ttlSeconds must be an integer between 3600 and 2592000" };
    }
    expiresAt = new Date(Date.now() + b.ttlSeconds * 1000);
  }

  if (b.expiresAt !== undefined && b.expiresAt !== null) {
    if (typeof b.expiresAt !== "string") {
      return { ok: false, code: "invalid_expires_at", message: "expiresAt must be a valid ISO date-time string in the future" };
    }
    const d = new Date(b.expiresAt);
    if (Number.isNaN(d.getTime()) || d.getTime() <= Date.now()) {
      return { ok: false, code: "invalid_expires_at", message: "expiresAt must be a valid ISO date-time string in the future" };
    }
    expiresAt = d;
  }

  return {
    ok: true,
    keyId: b.keyId,
    domain,
    publicKey: { kty: "OKP", crv: "Ed25519", x: jwk.x },
    instanceId,
    expiresAt,
  };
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

async function cacheKeyJwk(serviceId: string, keyId: string, domain: string, jwk: Ed25519Jwk, expiresAt?: Date | null) {
  if (!getIsValkeyConnected()) return;
  try {
    let ttl = CACHE_TTL_SECONDS;
    if (expiresAt) {
      const remaining = Math.floor((expiresAt.getTime() - Date.now()) / 1000);
      if (remaining <= 0) return;
      ttl = Math.min(ttl, remaining);
    }
    await valkey.set(
      cacheKey(serviceId, keyId),
      JSON.stringify({ ...jwk, kid: keyId, domain, expiresAt: expiresAt ? expiresAt.toISOString() : null }),
      "EX",
      ttl
    );
  } catch {
    // cache is best-effort
  }
}

export type RegisterKeyResult =
  | { status: 200 | 201; record: any; isIdempotent: boolean }
  | { status: 409; code: string; message: string };

/**
 * Store (or rotate) a service's public key.
 * - Idempotency: same keyId + publicKey + domain returns 200 with the existing record.
 * - Conflict: same keyId with different publicKey or domain returns 409 KEY_ID_CONFLICT.
 * - Cap: maximum 20 ACTIVE + ROTATING keys per domain. Past the cap, returns 409 KEY_LIMIT_REACHED.
 * - Instance-slot replacement: moving previous active key for the same instanceId to ROTATING (10m grace period).
 */
export async function registerSigningKey(
  tokenId: string,
  serviceId: string,
  reg: Extract<ParsedRegistration, { ok: true }>,
  request?: Request
): Promise<RegisterKeyResult> {
  const existing = await prisma.serviceSigningKey.findFirst({
    where: { serviceId, keyId: reg.keyId },
  });

  if (existing) {
    const existingJwk = existing.publicKeyJwk as unknown as Ed25519Jwk;
    if (existingJwk?.x === reg.publicKey.x && existing.domain.toLowerCase() === reg.domain.toLowerCase()) {
      // Idempotent re-registration
      return { status: 200, record: existing, isIdempotent: true };
    }
    return {
      status: 409,
      code: "KEY_ID_CONFLICT",
      message: `A different key with keyId '${reg.keyId}' is already registered`,
    };
  }

  const now = new Date();
  // Lazily revoke expired keys for this service & domain before counting against limit
  await prisma.serviceSigningKey.updateMany({
    where: {
      serviceId,
      domain: reg.domain,
      status: { in: ["ACTIVE", "ROTATING"] },
      expiresAt: { lte: now },
    },
    data: { status: "REVOKED", revokedAt: now },
  });

  const activeOrRotatingCount = await prisma.serviceSigningKey.count({
    where: {
      serviceId,
      domain: reg.domain,
      status: { in: ["ACTIVE", "ROTATING"] },
      OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
    },
  });

  if (activeOrRotatingCount >= MAX_KEYS_PER_DOMAIN) {
    return {
      status: 409,
      code: "KEY_LIMIT_REACHED",
      message: `Maximum limit of ${MAX_KEYS_PER_DOMAIN} active or rotating keys reached for domain '${reg.domain}'`,
    };
  }

  const graceExpiresAt = new Date(Date.now() + ROTATION_GRACE_PERIOD_MS);

  if (reg.instanceId) {
    // Instance-slot: move previous active key for this instance to ROTATING with a 10-minute grace period
    const prevKeys = await prisma.serviceSigningKey.findMany({
      where: {
        serviceId,
        domain: reg.domain,
        instanceId: reg.instanceId,
        status: "ACTIVE",
        keyId: { not: reg.keyId },
      },
    });

    for (const prev of prevKeys) {
      const newExpires = prev.expiresAt && prev.expiresAt < graceExpiresAt ? prev.expiresAt : graceExpiresAt;
      await prisma.serviceSigningKey.update({
        where: { id: prev.id },
        data: { status: "ROTATING", expiresAt: newExpires },
      });
      try {
        await recordAudit({
          action: "SIGNING_KEY_REPLACED",
          targetType: "service",
          targetId: serviceId,
          request,
          metadata: {
            replacedKeyId: prev.keyId,
            newKeyId: reg.keyId,
            domain: reg.domain,
            instanceId: reg.instanceId,
          },
        });
      } catch {
        // audit best-effort
      }
    }
  } else {
    // No instanceId: move previous active uninstanced keys for this domain to ROTATING with a 10-minute grace period
    const prevKeys = await prisma.serviceSigningKey.findMany({
      where: {
        serviceId,
        domain: reg.domain,
        instanceId: null,
        status: "ACTIVE",
        keyId: { not: reg.keyId },
      },
    });

    for (const prev of prevKeys) {
      const newExpires = prev.expiresAt && prev.expiresAt < graceExpiresAt ? prev.expiresAt : graceExpiresAt;
      await prisma.serviceSigningKey.update({
        where: { id: prev.id },
        data: { status: "ROTATING", expiresAt: newExpires },
      });
    }
  }

  const record = await prisma.serviceSigningKey.create({
    data: {
      serviceId,
      tokenId,
      keyId: reg.keyId,
      domain: reg.domain,
      publicKeyJwk: reg.publicKey,
      algorithm: "ed25519",
      instanceId: reg.instanceId ?? null,
      status: "ACTIVE",
      expiresAt: reg.expiresAt ?? null,
    },
  });

  await cacheKeyJwk(serviceId, reg.keyId, reg.domain, reg.publicKey, reg.expiresAt ?? null);

  try {
    await recordAudit({
      action: "SIGNING_KEY_REGISTERED",
      targetType: "service",
      targetId: serviceId,
      request,
      metadata: {
        keyId: reg.keyId,
        domain: reg.domain,
        instanceId: reg.instanceId ?? null,
        expiresAt: reg.expiresAt ? reg.expiresAt.toISOString() : null,
      },
    });
  } catch {
    // audit best-effort
  }

  return { status: 201, record, isIdempotent: false };
}

export async function touchSigningKey(serviceId: string, keyId: string): Promise<void> {
  try {
    await prisma.serviceSigningKey.updateMany({
      where: { serviceId, keyId },
      data: { lastUsedAt: new Date() },
    });
  } catch {
    // non-blocking
  }
}

export async function revokeSigningKey(
  serviceId: string,
  keyId: string,
  request?: Request
): Promise<{ ok: boolean; error?: string; record?: any }> {
  const found = await prisma.serviceSigningKey.findFirst({
    where: { serviceId, keyId },
  });
  if (!found) return { ok: false, error: "key_not_found" };

  const now = new Date();
  const updated = await prisma.serviceSigningKey.update({
    where: { id: found.id },
    data: { status: "REVOKED", revokedAt: now },
  });

  if (getIsValkeyConnected()) {
    try {
      await valkey.del(cacheKey(serviceId, keyId));
    } catch {
      // non-blocking
    }
  }

  // End any OAuth sessions bound to this key
  await revokeFamiliesForKey(keyId, "signing_key_revoked");

  try {
    await recordAudit({
      action: "SIGNING_KEY_REVOKED",
      targetType: "service",
      targetId: serviceId,
      request,
      metadata: { keyId, domain: found.domain },
    });
  } catch {
    // audit best-effort
  }

  return { ok: true, record: updated };
}

export async function listSigningKeys(serviceId: string, domain: string) {
  const host = domain.trim().toLowerCase();
  const now = new Date();

  // Lazily update expired keys
  await prisma.serviceSigningKey.updateMany({
    where: {
      serviceId,
      domain: host,
      status: { in: ["ACTIVE", "ROTATING"] },
      expiresAt: { lte: now },
    },
    data: { status: "REVOKED", revokedAt: now },
  });

  const rows = await prisma.serviceSigningKey.findMany({
    where: { serviceId, domain: host },
    orderBy: { createdAt: "desc" },
  });

  return rows.map((r) => {
    const isExpired = r.expiresAt && r.expiresAt.getTime() <= now.getTime();
    const status = isExpired ? "REVOKED" : r.status;
    return {
      id: r.id,
      keyId: r.keyId,
      domain: r.domain,
      status,
      instanceId: r.instanceId,
      createdAt: r.createdAt,
      expiresAt: r.expiresAt,
      lastUsedAt: r.lastUsedAt,
    };
  });
}

export interface ResolvedKey {
  keyId: string;
  domain: string;
  publicKey: crypto.KeyObject;
}

/** Look up a verifiable key (ACTIVE or ROTATING) from cache/DB only; never over the network. */
let testKeys: Map<string, { domain: string; jwk: Ed25519Jwk; expiresAt?: Date | null }> | null = null;
/** Test hook: serve keys from a table (keyId -> key) instead of Valkey/the database. */
export function setSigningKeysForTests(table: Record<string, { domain: string; jwk: Ed25519Jwk; expiresAt?: Date | null }> | null): void {
  testKeys = table ? new Map(Object.entries(table)) : null;
}

export async function resolveSigningKey(serviceId: string, keyId: string): Promise<ResolvedKey | null> {
  const now = Date.now();
  if (testKeys) {
    const t = testKeys.get(keyId);
    if (!t) return null;
    if (t.expiresAt && t.expiresAt.getTime() <= now) return null;
    return {
      keyId,
      domain: t.domain,
      publicKey: crypto.createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x: t.jwk.x }, format: "jwk" }),
    };
  }

  const ck = cacheKey(serviceId, keyId);
  let row: { domain: string; jwk: Ed25519Jwk; expiresAt?: string | null } | null = null;
  if (getIsValkeyConnected()) {
    try {
      const hit = await valkey.get(ck);
      if (hit) {
        const parsed = JSON.parse(hit);
        if (parsed.expiresAt && new Date(parsed.expiresAt).getTime() <= now) {
          await valkey.del(ck);
        } else {
          const { kid: _kid, domain, expiresAt, ...jwk } = parsed;
          row = { domain: domain ?? "", jwk, expiresAt };
        }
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
    if (found.expiresAt && found.expiresAt.getTime() <= now) {
      await prisma.serviceSigningKey.update({
        where: { id: found.id },
        data: { status: "REVOKED", revokedAt: new Date(now) },
      });
      try {
        await recordAudit({
          action: "SIGNING_KEY_EXPIRED",
          targetType: "service",
          targetId: serviceId,
          metadata: { keyId: found.keyId, domain: found.domain, expiresAt: found.expiresAt.toISOString() },
        });
      } catch {
        // audit best-effort
      }
      return null;
    }
    row = {
      domain: found.domain,
      jwk: found.publicKeyJwk as unknown as Ed25519Jwk,
      expiresAt: found.expiresAt ? found.expiresAt.toISOString() : null,
    };
    await cacheKeyJwk(serviceId, keyId, row.domain, row.jwk, found.expiresAt);
  }

  touchSigningKey(serviceId, keyId).catch(() => {});

  return {
    keyId,
    domain: row.domain,
    publicKey: crypto.createPublicKey({ key: row.jwk, format: "jwk" }),
  };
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
  const now = new Date();
  const rows = await prisma.serviceSigningKey.findMany({
    where: {
      serviceId: { in: serviceIds },
      domain: host,
      status: { in: ["ACTIVE", "ROTATING"] },
      OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
    },
    select: { keyId: true },
  });
  return {
    ok: rows.length > 0,
    domain: host,
    keyIds: Array.from(new Set(rows.map((r) => r.keyId))),
    ...(rows.length ? {} : { error: "No public key has been registered for this domain (run `npx daywalker init`)" }),
  };
}
