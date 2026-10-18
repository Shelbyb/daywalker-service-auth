import prisma from "./prisma";
import { setFlag } from "./one-time";

/**
 * Refresh token families (OAuth 2.0 Security BCP, RFC 9700 §4.14): every client-credentials grant starts a
 * family; each refresh rotates the family's single valid refresh token (`currentJti`). Presenting any
 * other token of the family means one of them leaked, so the whole family is revoked.
 *
 * The database is the source of truth. A Valkey flag mirrors revocation so that access tokens of a
 * revoked session are refused on the hot validate path without a database round trip.
 */

const revokedFlag = (familyId: string) => `daywalker:rt-revoked:${familyId}`;

export async function createFamily(f: {
  id: string;
  tokenId: string;
  keyId: string;
  domain: string;
  scope: string[];
  jti: string;
  expiresAt: Date;
}): Promise<void> {
  await prisma.refreshTokenFamily.create({
    data: { id: f.id, tokenId: f.tokenId, keyId: f.keyId, domain: f.domain, scope: f.scope, currentJti: f.jti, expiresAt: f.expiresAt },
  });
}

export async function revokeFamily(familyId: string, reason: string): Promise<void> {
  const row = await prisma.refreshTokenFamily.findUnique({ where: { id: familyId } });
  if (!row) return;
  await prisma.refreshTokenFamily
    .updateMany({ where: { id: familyId, revokedAt: null }, data: { revokedAt: new Date(), revokedReason: reason } });
  const ttl = Math.max(1, Math.ceil((row.expiresAt.getTime() - Date.now()) / 1000) + 3600);
  await setFlag(revokedFlag(familyId), ttl);
}

/** Revoke all active refresh token families associated with a specific keyId. */
export async function revokeFamiliesForKey(keyId: string, reason: string): Promise<void> {
  const rows = await prisma.refreshTokenFamily.findMany({
    where: { keyId, revokedAt: null },
    select: { id: true, expiresAt: true },
  });
  if (rows.length === 0) return;
  const now = new Date();
  await prisma.refreshTokenFamily.updateMany({
    where: { keyId, revokedAt: null },
    data: { revokedAt: now, revokedReason: reason },
  });
  for (const r of rows) {
    const ttl = Math.max(1, Math.ceil((r.expiresAt.getTime() - Date.now()) / 1000) + 3600);
    await setFlag(revokedFlag(r.id), ttl);
  }
}

export type RotateResult = { ok: true } | { ok: false; reason: "unknown" | "revoked" | "expired" | "reused" };

/**
 * Atomically swap the family's valid refresh token: succeeds only if `presentedJti` is the current one.
 * Any other jti of a known family is reuse: the family is revoked.
 */
export async function rotateFamily(familyId: string, presentedJti: string, nextJti: string): Promise<RotateResult> {
  const now = new Date();
  const swapped = await prisma.refreshTokenFamily.updateMany({
    where: { id: familyId, currentJti: presentedJti, revokedAt: null, expiresAt: { gt: now } },
    data: { currentJti: nextJti, rotations: { increment: 1 }, lastUsedAt: now },
  });
  if (swapped.count === 1) return { ok: true };

  const row = await prisma.refreshTokenFamily.findUnique({ where: { id: familyId } });
  if (!row) return { ok: false, reason: "unknown" };
  if (row.revokedAt) return { ok: false, reason: "revoked" };
  if (row.expiresAt <= now) return { ok: false, reason: "expired" };
  await revokeFamily(familyId, "refresh_token_reuse");
  return { ok: false, reason: "reused" };
}
