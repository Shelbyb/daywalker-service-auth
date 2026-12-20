import prisma from "@/lib/prisma";
import type { Prisma } from "@prisma/client";

export const APP_SIGNUP_UNAVAILABLE =
  "This signup link is for an application that isn't available. Check the link or sign up without it.";

export type ApplicationSignupResult =
  | {
      ok: true;
      application: { id: string; uuid: string; name: string; description: string | null };
      plan: {
        id: string;
        name: string;
        monthlyPriceCents: number;
        annualPriceCents: number | null;
        trialDays: number;
        features: string[];
      };
    }
  | { ok: false; message: string };

/**
 * Resolves an application signup link (public application UUID) to its default plan.
 * The application and plan must both be ACTIVE. Failures share one message so
 * a link can't be used to probe which applications exist.
 */
export async function resolveApplicationSignup(rawUuid: unknown): Promise<ApplicationSignupResult> {
  if (typeof rawUuid !== "string" || !/^[0-9a-f-]{36}$/i.test(rawUuid)) {
    return { ok: false, message: APP_SIGNUP_UNAVAILABLE };
  }
  const application = await prisma.application.findUnique({
    where: { uuid: rawUuid },
    include: { plans: { where: { isDefault: true, status: "ACTIVE" }, take: 1 } },
  });
  const plan = application?.plans[0];
  if (!application || application.status !== "ACTIVE" || !plan) {
    return { ok: false, message: APP_SIGNUP_UNAVAILABLE };
  }
  return {
    ok: true,
    application: { id: application.id, uuid: application.uuid, name: application.name, description: application.description },
    plan: {
      id: plan.id,
      name: plan.name,
      monthlyPriceCents: plan.monthlyPriceCents,
      annualPriceCents: plan.annualPriceCents,
      trialDays: plan.trialDays,
      features: plan.features,
    },
  };
}

/**
 * Subscribes a new user to the application's default plan. Free plans are active at once.
 * Paid plans wait for payment, which Stripe billing (a later phase) will confirm.
 */
export async function subscribeNewUser(
  userId: string,
  result: Extract<ApplicationSignupResult, { ok: true }>,
  db: Pick<Prisma.TransactionClient, "appSubscription"> = prisma
) {
  const status = result.plan.monthlyPriceCents === 0 ? "ACTIVE" : "PENDING_PAYMENT";
  return db.appSubscription.create({
    data: { userId, applicationId: result.application.id, planId: result.plan.id, status },
    select: { id: true, status: true, applicationId: true, planId: true },
  });
}
