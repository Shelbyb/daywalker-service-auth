import prisma from "@/lib/prisma";
import { recordAudit } from "@/lib/audit";
import type { AuthContext } from "@/lib/auth";

const DAY_MS = 24 * 60 * 60 * 1000;

/** Platform-wide counts and recent activity for the administrator dashboard. */
export async function getPlatformStats(now: Date = new Date()) {
  const last30Days = new Date(now.getTime() - 30 * DAY_MS);
  const last24Hours = new Date(now.getTime() - DAY_MS);

  const [
    users,
    admins,
    newUsers30d,
    applications,
    disabledApplications,
    activeSubscriptions,
    tokenRequests30d,
    tokenErrors30d,
    audit24h,
    recentAudit,
  ] = await Promise.all([
    prisma.user.count(),
    prisma.user.count({ where: { role: "ADMIN" } }),
    prisma.user.count({ where: { createdAt: { gte: last30Days } } }),
    prisma.application.count(),
    prisma.application.count({ where: { disabledAt: { not: null } } }),
    prisma.appSubscription.count({ where: { status: "ACTIVE" } }),
    prisma.tokenUsageLog.count({ where: { timestamp: { gte: last30Days } } }),
    prisma.tokenUsageLog.count({ where: { timestamp: { gte: last30Days }, statusCode: { gte: 400 } } }),
    prisma.auditLog.count({ where: { createdAt: { gte: last24Hours } } }),
    prisma.auditLog.findMany({
      orderBy: { createdAt: "desc" },
      take: 10,
      select: { id: true, action: true, actorEmail: true, actorType: true, targetType: true, targetId: true, createdAt: true },
    }),
  ]);

  return {
    generatedAt: now.toISOString(),
    users: { total: users, admins, newLast30Days: newUsers30d },
    applications: { total: applications, disabled: disabledApplications },
    subscriptions: { active: activeSubscriptions },
    usage: { requestsLast30Days: tokenRequests30d, errorsLast30Days: tokenErrors30d },
    audit: { eventsLast24Hours: audit24h, recent: recentAudit },
  };
}

/** Applications across every owner, with the owner's email and current switch state. */
export async function listAllApplications(options: { disabled?: boolean; take?: number } = {}) {
  const take = Math.min(Math.max(options.take ?? 100, 1), 500);
  const rows = await prisma.application.findMany({
    where: options.disabled === undefined ? undefined : options.disabled ? { disabledAt: { not: null } } : { disabledAt: null },
    orderBy: { createdAt: "desc" },
    take,
    select: {
      uuid: true,
      name: true,
      status: true,
      disabledAt: true,
      disabledReason: true,
      createdAt: true,
      owner: { select: { email: true } },
      _count: { select: { subscriptions: true, services: true } },
    },
  });
  return rows.map((row) => ({
    uuid: row.uuid,
    name: row.name,
    status: row.status,
    disabled: row.disabledAt !== null,
    disabledAt: row.disabledAt,
    disabledReason: row.disabledReason,
    createdAt: row.createdAt,
    ownerEmail: row.owner.email,
    subscriptionCount: row._count.subscriptions,
    serviceCount: row._count.services,
  }));
}

export class ApplicationNotFoundError extends Error {}

/**
 * Switches an application off or on. Writes an audit record for every change, including no-op
 * repeats, so the log shows who asked for what.
 */
export async function setApplicationDisabled(
  uuid: string,
  input: { disabled: boolean; reason?: string | null },
  auth: AuthContext,
  request?: Request
) {
  const application = await prisma.application.findUnique({
    where: { uuid },
    select: { id: true, uuid: true, name: true, disabledAt: true },
  });
  if (!application) throw new ApplicationNotFoundError("Application not found");

  const reason = input.disabled ? (input.reason?.trim() || null) : null;
  const updated = await prisma.application.update({
    where: { id: application.id },
    data: input.disabled
      ? { disabledAt: application.disabledAt ?? new Date(), disabledReason: reason }
      : { disabledAt: null, disabledReason: null },
    select: { uuid: true, name: true, disabledAt: true, disabledReason: true },
  });

  await recordAudit({
    action: input.disabled ? "application.disable" : "application.enable",
    targetType: "Application",
    targetId: application.uuid,
    metadata: { name: application.name, reason, wasDisabled: application.disabledAt !== null },
    auth,
    request,
  });

  return {
    uuid: updated.uuid,
    name: updated.name,
    disabled: updated.disabledAt !== null,
    disabledAt: updated.disabledAt,
    disabledReason: updated.disabledReason,
  };
}
