import crypto from "crypto";
import { AccountTokenType } from "@prisma/client";
import { prisma } from "./prisma";
import { getAppUrl } from "./env";
import { sendEmail } from "./email/mailer";
import { passwordResetEmail, inviteEmail } from "./email/templates";

export const PASSWORD_RESET_TTL_MINUTES = 60;
export const INVITE_TTL_DAYS = 7;

function hashToken(raw: string): string {
  return crypto.createHash("sha256").update(raw).digest("hex");
}

/**
 * Issue a single-use emailed token. Any earlier unused token of the same type
 * for the user is invalidated so only the newest link works.
 */
export async function createAccountToken(userId: string, type: AccountTokenType): Promise<string> {
  const raw = crypto.randomBytes(32).toString("base64url");
  const ttlMs =
    type === AccountTokenType.INVITE
      ? INVITE_TTL_DAYS * 24 * 60 * 60 * 1000
      : PASSWORD_RESET_TTL_MINUTES * 60 * 1000;

  await prisma.$transaction([
    prisma.accountToken.updateMany({
      where: { userId, type, usedAt: null },
      data: { usedAt: new Date() },
    }),
    prisma.accountToken.create({
      data: { userId, type, tokenHash: hashToken(raw), expiresAt: new Date(Date.now() + ttlMs) },
    }),
  ]);
  return raw;
}

/**
 * Look up a valid (unexpired, unused) token without consuming it.
 */
export async function findValidAccountToken(raw: string) {
  if (!raw) return null;
  const record = await prisma.accountToken.findUnique({
    where: { tokenHash: hashToken(raw) },
    include: { user: { select: { id: true, email: true, name: true, deletedAt: true } } },
  });
  if (!record || record.usedAt || record.expiresAt < new Date() || record.user.deletedAt) {
    return null;
  }
  return record;
}

/**
 * Atomically mark the token used. Returns false if it was already consumed.
 */
export async function consumeAccountToken(id: string): Promise<boolean> {
  const result = await prisma.accountToken.updateMany({
    where: { id, usedAt: null, expiresAt: { gt: new Date() } },
    data: { usedAt: new Date() },
  });
  return result.count === 1;
}

function linkFor(raw: string, type: AccountTokenType): string {
  const params = new URLSearchParams({ token: raw });
  if (type === AccountTokenType.INVITE) params.set("invite", "1");
  return `${getAppUrl()}/reset-password?${params.toString()}`;
}

export async function sendPasswordResetEmail(user: { id: string; email: string }): Promise<void> {
  const raw = await createAccountToken(user.id, AccountTokenType.PASSWORD_RESET);
  await sendEmail(passwordResetEmail(user.email, linkFor(raw, AccountTokenType.PASSWORD_RESET), PASSWORD_RESET_TTL_MINUTES));
}

export async function sendInviteEmail(
  user: { id: string; email: string },
  invitedBy: string | null
): Promise<void> {
  const raw = await createAccountToken(user.id, AccountTokenType.INVITE);
  await sendEmail(inviteEmail(user.email, linkFor(raw, AccountTokenType.INVITE), invitedBy, INVITE_TTL_DAYS));
}
