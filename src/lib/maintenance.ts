import { prisma } from "./prisma";
import { MAX_ATTEMPTS } from "./license/webhooks";

/**
 * Data retention. Kept free of Next.js imports so it can run from the
 * scheduler (src/instrumentation.ts) and the CLI (npm run maintenance:prune).
 */

export const RETENTION_SETTING_KEYS = {
  usageLogs: "usage_log_retention_days",
  auditLogs: "audit_log_retention_days",
} as const;

export const RETENTION_DEFAULTS = { usageLogs: 90, auditLogs: 365 };
export const RETENTION_LIMITS = { min: 1, max: 3650 };

async function readDays(key: string, fallback: number): Promise<number> {
  const setting = await prisma.systemSetting.findUnique({ where: { key } });
  const days = Number.parseInt(setting?.value ?? "", 10);
  return Number.isFinite(days) && days >= RETENTION_LIMITS.min ? days : fallback;
}

export async function getRetentionSettings() {
  const [usageLogs, auditLogs] = await Promise.all([
    readDays(RETENTION_SETTING_KEYS.usageLogs, RETENTION_DEFAULTS.usageLogs),
    readDays(RETENTION_SETTING_KEYS.auditLogs, RETENTION_DEFAULTS.auditLogs),
  ]);
  return { usageLogs, auditLogs };
}

export interface PruneResult {
  tokenUsageLogs: number;
  credentialUsageLogs: number;
  auditLogs: number;
  accountTokens: number;
  webhookEvents: number;
  licenseDeliveries: number;
  licenseInboundEvents: number;
  licenseAuditEvents: number;
  licenseRefreshTokens: number;
  refreshTokenFamilies: number;
  idempotencyKeys: number;
  emailMfaCodes: number;
}

export async function pruneOldData(now = new Date()): Promise<PruneResult> {
  const { usageLogs, auditLogs } = await getRetentionSettings();
  const day = 24 * 60 * 60 * 1000;
  const usageCutoff = new Date(now.getTime() - usageLogs * day);
  const auditCutoff = new Date(now.getTime() - auditLogs * day);
  const shortCutoff = new Date(now.getTime() - 30 * day);

  const [
    tokenUsage,
    credentialUsage,
    audit,
    accountTokens,
    webhookEvents,
    licenseDeliveries,
    licenseInbound,
    licenseAudit,
    refreshTokens,
    refreshFamilies,
    idempotencyKeys,
    emailMfaCodes,
  ] = await Promise.all([
    prisma.tokenUsageLog.deleteMany({ where: { timestamp: { lt: usageCutoff } } }),
    prisma.clientCredentialUsageLog.deleteMany({ where: { timestamp: { lt: usageCutoff } } }),
    prisma.auditLog.deleteMany({ where: { createdAt: { lt: auditCutoff } } }),
    // Expired or used reset/invite links are useless after 30 days
    prisma.accountToken.deleteMany({
      where: { OR: [{ expiresAt: { lt: shortCutoff } }, { usedAt: { lt: shortCutoff } }] },
    }),
    // Stripe stops retrying after 3 days; 30 days of idempotency history is plenty
    prisma.processedWebhookEvent.deleteMany({ where: { createdAt: { lt: shortCutoff } } }),
    // License webhooks: delivered ones after 30 days, and ones that used up every retry after 30 days
    prisma.licenseWebhookDelivery.deleteMany({
      where: {
        OR: [
          { deliveredAt: { lt: shortCutoff } },
          { deliveredAt: null, attempts: { gte: MAX_ATTEMPTS }, createdAt: { lt: shortCutoff } },
        ],
      },
    }),
    // Inbound vendor events are kept 30 days. Their ids are what stops a replay, so this must stay longer than any vendor retry window.
    prisma.licenseInboundWebhookEvent.deleteMany({ where: { receivedAt: { lt: shortCutoff } } }),
    // License audit events follow the audit-log retention setting
    prisma.licenseAuditEvent.deleteMany({ where: { createdAt: { lt: auditCutoff } } }),
    // An expired refresh token is already refused, so it can go 30 days after it expired
    prisma.licenseRefreshToken.deleteMany({ where: { expiresAt: { lt: shortCutoff } } }),
    prisma.refreshTokenFamily.deleteMany({ where: { expiresAt: { lt: shortCutoff } } }),
    // An expired idempotency key is already treated as absent
    prisma.idempotencyKey.deleteMany({ where: { expiresAt: { lt: now } } }),
    // Login codes last minutes; the record is only kept for 30 days
    prisma.emailMfaCode.deleteMany({ where: { createdAt: { lt: shortCutoff } } }),
  ]);

  const result: PruneResult = {
    tokenUsageLogs: tokenUsage.count,
    credentialUsageLogs: credentialUsage.count,
    auditLogs: audit.count,
    accountTokens: accountTokens.count,
    webhookEvents: webhookEvents.count,
    licenseDeliveries: licenseDeliveries.count,
    licenseInboundEvents: licenseInbound.count,
    licenseAuditEvents: licenseAudit.count,
    licenseRefreshTokens: refreshTokens.count,
    refreshTokenFamilies: refreshFamilies.count,
    idempotencyKeys: idempotencyKeys.count,
    emailMfaCodes: emailMfaCodes.count,
  };

  if (Object.values(result).some((n) => n > 0)) {
    await prisma.auditLog.create({
      data: { actorType: "SYSTEM", actorEmail: "maintenance", action: "maintenance.prune", metadata: { ...result } },
    });
  }
  return result;
}
