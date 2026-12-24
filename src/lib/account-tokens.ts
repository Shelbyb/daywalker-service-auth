import crypto from "crypto";
import { AccountTokenType } from "@prisma/client";
import { prisma } from "./prisma";
import { getAppUrl } from "./env";
import { sendEmail } from "./email/mailer";
import { passwordResetEmail, inviteEmail, verificationEmail, completeSignupEmail } from "./email/templates";

export const PASSWORD_RESET_TTL_MINUTES = 60;
export const INVITE_TTL_DAYS = 7;
export const EMAIL_VERIFICATION_TTL_HOURS = 24;

const TTL_MS: Record<AccountTokenType, number> = {
  [AccountTokenType.PASSWORD_RESET]: PASSWORD_RESET_TTL_MINUTES * 60 * 1000,
  [AccountTokenType.INVITE]: INVITE_TTL_DAYS * 24 * 60 * 60 * 1000,
  [AccountTokenType.EMAIL_VERIFICATION]: EMAIL_VERIFICATION_TTL_HOURS * 60 * 60 * 1000,
};

import { hashToken, legacyTokenHash } from "./token";

/**
 * Issue a single-use emailed token. Any earlier unused token of the same type
 * for the user is invalidated so only the newest link works.
 */
export async function createAccountToken(userId: string, type: AccountTokenType): Promise<string> {
  const raw = crypto.randomBytes(32).toString("base64url");
  const ttlMs = TTL_MS[type];

  await prisma.$transaction([
    prisma.accountToken.updateMany({
      where: { userId, type, usedAt: null },
      data: { usedAt: new Date() },
    }),
    prisma.accountToken.create({
      data: { userId, type, tokenHash: await hashToken(raw), expiresAt: new Date(Date.now() + ttlMs) },
    }),
  ]);
  return raw;
}

/**
 * Look up a valid (unexpired, unused) token without consuming it.
 */
export async function findValidAccountToken(raw: string) {
  if (!raw) return null;
  const include = { user: { select: { id: true, email: true, name: true, deletedAt: true, emailVerifiedAt: true } } } as const;
  let record = await prisma.accountToken.findUnique({ where: { tokenHash: await hashToken(raw) }, include });
  if (!record) {
    const legacy = await prisma.accountToken.findUnique({ where: { tokenHash: legacyTokenHash(raw) }, include });
    if (legacy) {
      // Rewrite a pre-pepper row the first time it is used. A concurrent rewrite just loses the race.
      await prisma.accountToken.update({ where: { id: legacy.id }, data: { tokenHash: await hashToken(raw) } }).catch(() => undefined);
      record = legacy;
    }
  }
  if (!record || record.usedAt || record.expiresAt < new Date() || record.user.deletedAt) {
    return null;
  }
  return record;
}

/**
 * Atomically mark the token used. Returns false if it was already consumed.
 * Any emailed link proves the user controls the inbox, so the email is marked
 * verified as well.
 */
export async function consumeAccountToken(id: string): Promise<boolean> {
  const result = await prisma.accountToken.updateMany({
    where: { id, usedAt: null, expiresAt: { gt: new Date() } },
    data: { usedAt: new Date() },
  });
  if (result.count !== 1) return false;

  const token = await prisma.accountToken.findUnique({ where: { id }, select: { userId: true } });
  if (token) {
    await prisma.user.updateMany({
      where: { id: token.userId, emailVerifiedAt: null },
      data: { emailVerifiedAt: new Date() },
    });
  }
  return true;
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

export async function sendVerificationEmail(user: { id: string; email: string }): Promise<void> {
  const raw = await createAccountToken(user.id, AccountTokenType.EMAIL_VERIFICATION);
  const url = `${getAppUrl()}/verify-email?${new URLSearchParams({ token: raw }).toString()}`;
  await sendEmail(verificationEmail(user.email, url, EMAIL_VERIFICATION_TTL_HOURS));
}

/**
 * Repeat signup for an email whose account is still unverified: send a password-set
 * link instead of a verification link, so the inbox owner chooses the final password.
 * Earlier verification links are invalidated, since they would activate the old password.
 */
export async function sendCompleteSignupEmail(user: { id: string; email: string }): Promise<void> {
  await prisma.accountToken.updateMany({
    where: { userId: user.id, type: AccountTokenType.EMAIL_VERIFICATION, usedAt: null },
    data: { usedAt: new Date() },
  });
  const raw = await createAccountToken(user.id, AccountTokenType.PASSWORD_RESET);
  await sendEmail(completeSignupEmail(user.email, linkFor(raw, AccountTokenType.PASSWORD_RESET), PASSWORD_RESET_TTL_MINUTES));
}
