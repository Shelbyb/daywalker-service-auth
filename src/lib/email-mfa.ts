import crypto from "node:crypto";
import prisma from "@/lib/prisma";
import { sendEmail } from "@/lib/email/mailer";
import { emailMfaCodeEmail } from "@/lib/email/templates";

/** Six-digit codes that expire quickly, can be used once, and are locked after a few wrong guesses. */
export const EMAIL_MFA_TTL_MINUTES = 10;
export const EMAIL_MFA_MAX_ATTEMPTS = 5;

export function hashCode(userId: string, code: string): string {
  // Salted with the user id so the same code hashes differently for each account
  return crypto.createHash("sha256").update(`${userId}:${code}`).digest("hex");
}

/** Creates a fresh code, invalidates older unused codes, and emails the new one. */
export async function issueEmailMfaCode(user: { id: string; email: string }, now: Date = new Date()): Promise<void> {
  const code = crypto.randomInt(0, 1_000_000).toString().padStart(6, "0");
  await prisma.$transaction([
    prisma.emailMfaCode.updateMany({ where: { userId: user.id, usedAt: null }, data: { usedAt: now } }),
    prisma.emailMfaCode.create({
      data: {
        userId: user.id,
        codeHash: hashCode(user.id, code),
        expiresAt: new Date(now.getTime() + EMAIL_MFA_TTL_MINUTES * 60 * 1000),
      },
    }),
  ]);
  await sendEmail(emailMfaCodeEmail(user.email, code, EMAIL_MFA_TTL_MINUTES));
}

/**
 * Checks a submitted code against the newest live code. Every wrong guess counts toward the limit;
 * a correct guess marks the code used so it can't be replayed.
 */
export async function verifyEmailMfaCode(userId: string, submitted: string, now: Date = new Date()): Promise<boolean> {
  if (!/^\d{6}$/.test(submitted)) return false;
  const row = await prisma.emailMfaCode.findFirst({
    where: { userId, usedAt: null, expiresAt: { gt: now } },
    orderBy: { createdAt: "desc" },
  });
  if (!row || row.attempts >= EMAIL_MFA_MAX_ATTEMPTS) return false;

  const expected = Buffer.from(row.codeHash, "hex");
  const actual = Buffer.from(hashCode(userId, submitted), "hex");
  const matches = expected.length === actual.length && crypto.timingSafeEqual(expected, actual);

  if (!matches) {
    await prisma.emailMfaCode.update({ where: { id: row.id }, data: { attempts: { increment: 1 } } });
    return false;
  }
  // Consume only when the update still finds the code unused, so two parallel right guesses can't both win
  const consumed = await prisma.emailMfaCode.updateMany({ where: { id: row.id, usedAt: null }, data: { usedAt: now } });
  return consumed.count === 1;
}
