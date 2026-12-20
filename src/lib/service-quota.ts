import prisma from "@/lib/prisma";
import { evaluateQuota } from "@/lib/app-plans";

export type ServiceQuotaDecision =
  | { ok: true }
  | {
      ok: false;
      status: 403 | 429;
      code: "APPLICATION_DISABLED" | "NO_SUBSCRIPTION" | "QUOTA_EXCEEDED";
      message: string;
    };

/**
 * Enforces the application plan for a validated token. Only services linked to an application are
 * checked; a service with no application keeps its existing behavior.
 *
 * The subscriber is the token's owner. Usage counts only successful validations (status 200) for that
 * owner's tokens on the application's services, so denied requests never count toward the quota.
 *
 * Known gaps: counts come from the usage log, so they are approximate under bursts. The monthly
 * unique-users limit isn't enforced yet, because it isn't defined per subscriber.
 */
export async function checkServiceQuota(
  service: { name: string; applicationId?: string | null },
  subscriberId: string,
  now: Date = new Date()
): Promise<ServiceQuotaDecision> {
  if (!service.applicationId) return { ok: true };

  const application = await prisma.application.findUnique({
    where: { id: service.applicationId },
    select: { disabledAt: true },
  });
  if (application?.disabledAt) {
    return {
      ok: false,
      status: 403,
      code: "APPLICATION_DISABLED",
      message: `Application for service '${service.name}' is disabled`,
    };
  }

  const subscription = await prisma.appSubscription.findUnique({
    where: { userId_applicationId: { userId: subscriberId, applicationId: service.applicationId } },
    include: { plan: true },
  });
  if (!subscription || subscription.status !== "ACTIVE") {
    return {
      ok: false,
      status: 403,
      code: "NO_SUBSCRIPTION",
      message: `No active subscription covers service '${service.name}'`,
    };
  }

  const plan = subscription.plan;
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const hourStart = new Date(now.getTime() - 60 * 60 * 1000);
  const scope = {
    statusCode: 200,
    apiToken: { userId: subscriberId },
    service: { applicationId: service.applicationId },
  };

  const [monthlyRequests, requestsThisHour] = await Promise.all([
    plan.monthlyRequests !== null
      ? prisma.tokenUsageLog.count({ where: { ...scope, timestamp: { gte: monthStart } } })
      : Promise.resolve(0),
    plan.requestsPerHour !== null
      ? prisma.tokenUsageLog.count({ where: { ...scope, timestamp: { gte: hourStart } } })
      : Promise.resolve(0),
  ]);

  const decision = evaluateQuota(
    { monthlyRequests: plan.monthlyRequests, requestsPerHour: plan.requestsPerHour, monthlyUniqueUsers: null },
    { monthlyRequests, requestsThisHour, monthlyUniqueUsers: 0 }
  );
  if (decision.allowed) return { ok: true };

  const message =
    decision.limit === "monthlyRequests"
      ? `Monthly request limit of ${plan.monthlyRequests} reached for plan '${plan.name}'`
      : `Hourly request limit of ${plan.requestsPerHour} reached for plan '${plan.name}'`;
  return { ok: false, status: 429, code: "QUOTA_EXCEEDED", message };
}
