import { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { recordAudit } from "@/lib/audit";
import type { AuthContext } from "@/lib/auth";

export const CODE_PATTERN = /^[A-Z0-9][A-Z0-9_-]{2,39}$/;

export class DiscountValidationError extends Error {}
export class DiscountNotFoundError extends Error {}

export function normalizeCode(raw: unknown): string {
  if (typeof raw !== "string") throw new DiscountValidationError("discountCode must be a string");
  const code = raw.trim().toUpperCase();
  if (!CODE_PATTERN.test(code)) {
    throw new DiscountValidationError("Discount codes are 3–40 letters, digits, '-' or '_'");
  }
  return code;
}

export type DiscountCheck =
  | { ok: true; code: { id: string; code: string; percentOff: number; applicationId: string | null } }
  | { ok: false; message: string };

/**
 * Whether a code can be entered now. Used at signup before any account work, so a bad code is
 * reported up front. The user-facing message is generic enough not to reveal anything about accounts.
 */
export async function checkDiscountCode(raw: unknown, applicationId: string | null, now: Date = new Date()): Promise<DiscountCheck> {
  let code: string;
  try {
    code = normalizeCode(raw);
  } catch (err) {
    return { ok: false, message: (err as Error).message };
  }
  const row = await prisma.discountCode.findUnique({
    where: { code },
    select: { id: true, code: true, percentOff: true, applicationId: true, active: true, expiresAt: true, maxRedemptions: true, redemptionCount: true },
  });
  const invalid = "That discount code isn't valid.";
  if (!row || !row.active) return { ok: false, message: invalid };
  if (row.expiresAt && row.expiresAt <= now) return { ok: false, message: invalid };
  if (row.maxRedemptions !== null && row.redemptionCount >= row.maxRedemptions) return { ok: false, message: invalid };
  if (row.applicationId && row.applicationId !== applicationId) {
    return { ok: false, message: "That discount code doesn't apply to this signup." };
  }
  return { ok: true, code: { id: row.id, code: row.code, percentOff: row.percentOff, applicationId: row.applicationId } };
}

/**
 * Records the redemption inside the caller's transaction. The count is bumped with a conditional
 * update, so two signups can't both take the last slot. Throws if the code is exhausted, which
 * rolls back the account creation.
 */
export async function redeemDiscountCode(tx: Prisma.TransactionClient, codeId: string, userId: string) {
  // One statement checks and bumps the count, so concurrent signups can't both take the last slot.
  const bumped = await tx.$executeRaw`
    UPDATE "discount_codes"
    SET "redemptionCount" = "redemptionCount" + 1, "updatedAt" = NOW()
    WHERE "id" = ${codeId}
      AND "active" = true
      AND ("expiresAt" IS NULL OR "expiresAt" > NOW())
      AND ("maxRedemptions" IS NULL OR "redemptionCount" < "maxRedemptions")`;
  if (bumped === 0) throw new DiscountValidationError("That discount code isn't valid.");
  await tx.discountRedemption.create({ data: { codeId, userId } });
}

export async function listDiscountCodes() {
  const rows = await prisma.discountCode.findMany({
    orderBy: { createdAt: "desc" },
    take: 200,
    select: {
      id: true,
      code: true,
      percentOff: true,
      applicationId: true,
      maxRedemptions: true,
      redemptionCount: true,
      expiresAt: true,
      active: true,
      createdAt: true,
    },
  });
  return rows;
}

export interface DiscountCodeInput {
  code: unknown;
  percentOff: unknown;
  applicationId?: string | null;
  maxRedemptions?: number | null;
  expiresAt?: string | null;
}

export async function createDiscountCode(input: DiscountCodeInput, auth: AuthContext, request?: Request) {
  const code = normalizeCode(input.code);
  if (typeof input.percentOff !== "number" || !Number.isInteger(input.percentOff) || input.percentOff < 1 || input.percentOff > 100) {
    throw new DiscountValidationError("percentOff must be a whole number from 1 to 100");
  }
  if (input.maxRedemptions !== undefined && input.maxRedemptions !== null && (!Number.isInteger(input.maxRedemptions) || input.maxRedemptions < 1)) {
    throw new DiscountValidationError("maxRedemptions must be a whole number of at least 1");
  }
  let expiresAt: Date | null = null;
  if (input.expiresAt) {
    expiresAt = new Date(input.expiresAt);
    if (Number.isNaN(expiresAt.getTime())) throw new DiscountValidationError("expiresAt must be a valid date");
  }
  if (input.applicationId) {
    const app = await prisma.application.findUnique({ where: { id: input.applicationId }, select: { id: true } });
    if (!app) throw new DiscountNotFoundError("Application not found");
  }

  try {
    const row = await prisma.discountCode.create({
      data: {
        code,
        percentOff: input.percentOff,
        applicationId: input.applicationId ?? null,
        maxRedemptions: input.maxRedemptions ?? null,
        expiresAt,
      },
      select: { id: true, code: true, percentOff: true, applicationId: true, maxRedemptions: true, expiresAt: true, active: true },
    });
    await recordAudit({
      action: "discount_code.create",
      targetType: "DiscountCode",
      targetId: row.id,
      metadata: { label: row.code, percentOff: row.percentOff, scopedToApplication: row.applicationId !== null },
      auth,
      request,
    });
    return row;
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      throw new DiscountValidationError("A discount code with that name already exists");
    }
    throw err;
  }
}

/** Deactivate or reactivate a code. Codes are never deleted, so their redemption history stays intact. */
export async function setDiscountCodeActive(id: string, active: boolean, auth: AuthContext, request?: Request) {
  const existing = await prisma.discountCode.findUnique({ where: { id }, select: { id: true, code: true, active: true } });
  if (!existing) throw new DiscountNotFoundError("Discount code not found");
  const row = await prisma.discountCode.update({ where: { id }, data: { active }, select: { id: true, code: true, active: true } });
  await recordAudit({
    action: active ? "discount_code.enable" : "discount_code.disable",
    targetType: "DiscountCode",
    targetId: id,
    metadata: { label: existing.code, wasActive: existing.active },
    auth,
    request,
  });
  return row;
}
