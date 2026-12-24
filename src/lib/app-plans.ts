import prisma from "@/lib/prisma";

export const MAX_PRICE_CENTS = 100_000_000; // $1,000,000.00
export const MAX_TRIAL_DAYS = 365;
export const MAX_FEATURES = 50;
export const MAX_FEATURE_LENGTH = 80;
export const SUPPORTED_CURRENCIES = ["usd"] as const;

export interface PlanInput {
  name?: unknown;
  description?: unknown;
  currency?: unknown;
  monthlyPriceCents?: unknown;
  annualPriceCents?: unknown;
  trialDays?: unknown;
  monthlyRequests?: unknown;
  requestsPerHour?: unknown;
  monthlyUniqueUsers?: unknown;
  seats?: unknown;
  features?: unknown;
  isDefault?: unknown;
}

export interface NormalizedPlan {
  name: string;
  description: string | null;
  currency: string;
  monthlyPriceCents: number;
  annualPriceCents: number | null;
  trialDays: number;
  monthlyRequests: number | null;
  requestsPerHour: number | null;
  monthlyUniqueUsers: number | null;
  seats: number | null;
  features: string[];
  isDefault: boolean;
}

export type ValidationResult = { ok: true; value: NormalizedPlan } | { ok: false; message: string };

const isNonNegInt = (v: unknown, max: number): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= max;

/** Optional positive integer limit. `null` or `undefined` means unlimited. */
function optionalLimit(v: unknown, field: string): { ok: true; value: number | null } | { ok: false; message: string } {
  if (v === undefined || v === null) return { ok: true, value: null };
  if (typeof v !== "number" || !Number.isInteger(v) || v < 1 || v > 1_000_000_000) {
    return { ok: false, message: `${field} must be a positive whole number or null (unlimited)` };
  }
  return { ok: true, value: v };
}

/**
 * Validates a plan. Pricing rules:
 * - monthly price 0 means a free plan. Free plans cannot have an annual price or a trial.
 * - the annual price, if set, is the total charged per year. It must not exceed 12 months at the monthly price.
 */
export function normalizePlan(input: PlanInput): ValidationResult {
  if (typeof input.name !== "string" || !input.name.trim() || input.name.trim().length > 100) {
    return { ok: false, message: "name is required (1–100 characters)" };
  }

  const currency = input.currency === undefined ? "usd" : input.currency;
  if (typeof currency !== "string" || !(SUPPORTED_CURRENCIES as readonly string[]).includes(currency)) {
    return { ok: false, message: `currency must be one of: ${SUPPORTED_CURRENCIES.join(", ")}` };
  }

  const monthly = input.monthlyPriceCents === undefined ? 0 : input.monthlyPriceCents;
  if (!isNonNegInt(monthly, MAX_PRICE_CENTS)) {
    return { ok: false, message: "monthlyPriceCents must be a whole number of cents from 0 to 100000000" };
  }

  let annual: number | null = null;
  if (input.annualPriceCents !== undefined && input.annualPriceCents !== null) {
    if (!isNonNegInt(input.annualPriceCents, MAX_PRICE_CENTS)) {
      return { ok: false, message: "annualPriceCents must be a whole number of cents from 0 to 100000000 or null" };
    }
    annual = input.annualPriceCents;
    if (annual > monthly * 12) {
      return { ok: false, message: "annualPriceCents cannot exceed 12 times monthlyPriceCents" };
    }
  }

  const trialDays = input.trialDays === undefined ? 0 : input.trialDays;
  if (!isNonNegInt(trialDays, MAX_TRIAL_DAYS)) {
    return { ok: false, message: `trialDays must be a whole number from 0 to ${MAX_TRIAL_DAYS}` };
  }
  if (monthly === 0 && (annual !== null || trialDays > 0)) {
    return { ok: false, message: "free plans cannot have an annual price or a trial" };
  }

  const monthlyRequests = optionalLimit(input.monthlyRequests, "monthlyRequests");
  if (!monthlyRequests.ok) return monthlyRequests;
  const requestsPerHour = optionalLimit(input.requestsPerHour, "requestsPerHour");
  if (!requestsPerHour.ok) return requestsPerHour;
  const monthlyUniqueUsers = optionalLimit(input.monthlyUniqueUsers, "monthlyUniqueUsers");
  if (!monthlyUniqueUsers.ok) return monthlyUniqueUsers;
  const seats = optionalLimit(input.seats, "seats");
  if (!seats.ok) return seats;

  let features: string[] = [];
  if (input.features !== undefined && input.features !== null) {
    if (!Array.isArray(input.features) || input.features.length > MAX_FEATURES) {
      return { ok: false, message: `features must be an array of at most ${MAX_FEATURES} strings` };
    }
    for (const f of input.features) {
      if (typeof f !== "string" || !f.trim() || f.trim().length > MAX_FEATURE_LENGTH) {
        return { ok: false, message: `each feature must be 1–${MAX_FEATURE_LENGTH} characters` };
      }
    }
    features = [...new Set((input.features as string[]).map((f) => f.trim()))];
  }

  if (input.description !== undefined && input.description !== null && (typeof input.description !== "string" || input.description.length > 500)) {
    return { ok: false, message: "description must be a string up to 500 characters" };
  }

  return {
    ok: true,
    value: {
      name: input.name.trim(),
      description: typeof input.description === "string" ? input.description.trim() || null : null,
      currency,
      monthlyPriceCents: monthly,
      annualPriceCents: annual,
      trialDays,
      monthlyRequests: monthlyRequests.value,
      requestsPerHour: requestsPerHour.value,
      monthlyUniqueUsers: monthlyUniqueUsers.value,
      seats: seats.value,
      features,
      isDefault: input.isDefault === true,
    },
  };
}

/**
 * Percentage saved by paying annually versus twelve monthly payments, rounded to a whole percent.
 * Returns null when there is no annual price or it gives no discount, so buyers only see real savings.
 */
export function annualSavingsPercent(monthlyPriceCents: number, annualPriceCents: number | null): number | null {
  if (annualPriceCents === null || monthlyPriceCents <= 0) return null;
  const yearAtMonthly = monthlyPriceCents * 12;
  if (annualPriceCents >= yearAtMonthly) return null;
  return Math.round(((yearAtMonthly - annualPriceCents) / yearAtMonthly) * 100);
}

export interface PlanUsage {
  monthlyRequests: number;
  requestsThisHour: number;
  monthlyUniqueUsers: number;
}

export type QuotaDecision = { allowed: true } | { allowed: false; limit: "monthlyRequests" | "requestsPerHour" | "monthlyUniqueUsers" };

/**
 * Pure quota check against a plan's limits. Enforcement wiring into validation comes in a later phase.
 * A limit of `null` is unlimited.
 */
export function evaluateQuota(
  plan: Pick<NormalizedPlan, "monthlyRequests" | "requestsPerHour" | "monthlyUniqueUsers">,
  usage: PlanUsage
): QuotaDecision {
  if (plan.monthlyRequests !== null && usage.monthlyRequests >= plan.monthlyRequests) {
    return { allowed: false, limit: "monthlyRequests" };
  }
  if (plan.requestsPerHour !== null && usage.requestsThisHour >= plan.requestsPerHour) {
    return { allowed: false, limit: "requestsPerHour" };
  }
  if (plan.monthlyUniqueUsers !== null && usage.monthlyUniqueUsers > plan.monthlyUniqueUsers) {
    return { allowed: false, limit: "monthlyUniqueUsers" };
  }
  return { allowed: true };
}

export async function listPlans(applicationId: string) {
  return prisma.appPlan.findMany({
    where: { applicationId },
    orderBy: [{ isDefault: "desc" }, { monthlyPriceCents: "asc" }],
  });
}

/** Creates a plan. When `isDefault` is set, any other default for the application is cleared in the same transaction. */
export async function createPlan(applicationId: string, plan: NormalizedPlan) {
  return prisma.$transaction(async (tx) => {
    if (plan.isDefault) {
      await tx.appPlan.updateMany({ where: { applicationId, isDefault: true }, data: { isDefault: false } });
    }
    return tx.appPlan.create({ data: { ...plan, applicationId } });
  });
}

export async function updatePlan(
  applicationId: string,
  planId: string,
  data: Partial<NormalizedPlan> & { status?: "ACTIVE" | "REVOKED" }
) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.appPlan.findFirst({ where: { id: planId, applicationId } });
    if (!existing) return null;
    if (data.isDefault === true) {
      await tx.appPlan.updateMany({ where: { applicationId, isDefault: true, NOT: { id: planId } }, data: { isDefault: false } });
    }
    return tx.appPlan.update({ where: { id: planId }, data });
  });
}
