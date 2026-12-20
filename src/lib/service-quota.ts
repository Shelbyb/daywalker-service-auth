import prisma from "@/lib/prisma";
import valkey, { getIsValkeyConnected } from "@/lib/valkey";
import { evaluateQuota } from "@/lib/app-plans";

/** Counters in Valkey, one per subscriber, application and month or hour. */
const MONTH_TTL_SECONDS = 40 * 24 * 60 * 60;
const HOUR_TTL_SECONDS = 2 * 60 * 60;

function monthKey(subscriberId: string, applicationId: string, now: Date): string {
  const ym = `${now.getUTCFullYear()}${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
  return `quota:req:${applicationId}:${subscriberId}:m:${ym}`;
}

function hourKey(subscriberId: string, applicationId: string, now: Date): string {
  const hour = now.toISOString().slice(0, 13).replace(/[-T]/g, "");
  return `quota:req:${applicationId}:${subscriberId}:h:${hour}`;
}

/**
 * Successful requests so far this month and this hour. Valkey is the source; if it is down, the usage
 * log is counted instead, which is slower but still correct.
 */
async function currentCounts(
  subscriberId: string,
  applicationId: string,
  now: Date,
  need: { month: boolean; hour: boolean }
): Promise<{ monthlyRequests: number; requestsThisHour: number }> {
  if (getIsValkeyConnected()) {
    try {
      const [m, h] = await Promise.all([
        need.month ? valkey.get(monthKey(subscriberId, applicationId, now)) : Promise.resolve(null),
        need.hour ? valkey.get(hourKey(subscriberId, applicationId, now)) : Promise.resolve(null),
      ]);
      return { monthlyRequests: Number(m ?? 0), requestsThisHour: Number(h ?? 0) };
    } catch {
      // fall through to the usage log
    }
  }
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const hourStart = new Date(now.getTime() - 60 * 60 * 1000);
  const scope = { statusCode: 200, apiToken: { userId: subscriberId }, service: { applicationId } };
  const [monthlyRequests, requestsThisHour] = await Promise.all([
    need.month ? prisma.tokenUsageLog.count({ where: { ...scope, timestamp: { gte: monthStart } } }) : Promise.resolve(0),
    need.hour ? prisma.tokenUsageLog.count({ where: { ...scope, timestamp: { gte: hourStart } } }) : Promise.resolve(0),
  ]);
  return { monthlyRequests, requestsThisHour };
}

/**
 * Counts one successful validation toward the subscriber's application plan. Call only after the request
 * has been allowed end to end, so denied requests never use up quota. Failures are logged, not thrown.
 */
export async function recordServiceQuotaUse(
  service: { applicationId?: string | null },
  subscriberId: string,
  now: Date = new Date()
): Promise<void> {
  if (!service.applicationId || !getIsValkeyConnected()) return;
  const m = monthKey(subscriberId, service.applicationId, now);
  const h = hourKey(subscriberId, service.applicationId, now);
  try {
    const multi = valkey.multi();
    multi.incr(m).expire(m, MONTH_TTL_SECONDS);
    multi.incr(h).expire(h, HOUR_TTL_SECONDS);
    await multi.exec();
  } catch (err) {
    console.warn("[Quota Counter Error]", err);
  }
}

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
 * Counts live in Valkey (see recordServiceQuotaUse), with the usage log as the fallback. Requests that are
 * allowed in parallel can overshoot a limit by the number in flight. The monthly unique-users limit isn't
 * enforced yet, because it isn't defined per subscriber.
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
  const { monthlyRequests, requestsThisHour } = await currentCounts(subscriberId, service.applicationId, now, {
    month: plan.monthlyRequests !== null,
    hour: plan.requestsPerHour !== null,
  });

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
