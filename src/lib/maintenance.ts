import { prisma } from "./prisma";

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
}

export async function pruneOldData(now = new Date()): Promise<PruneResult> {
  const { usageLogs, auditLogs } = await getRetentionSettings();
  const day = 24 * 60 * 60 * 1000;
  const usageCutoff = new Date(now.getTime() - usageLogs * day);
  const auditCutoff = new Date(now.getTime() - auditLogs * day);
  const shortCutoff = new Date(now.getTime() - 30 * day);

  const [tokenUsage, credentialUsage, audit, accountTokens, webhookEvents] = await Promise.all([
    prisma.tokenUsageLog.deleteMany({ where: { timestamp: { lt: usageCutoff } } }),
    prisma.clientCredentialUsageLog.deleteMany({ where: { timestamp: { lt: usageCutoff } } }),
    prisma.auditLog.deleteMany({ where: { createdAt: { lt: auditCutoff } } }),
    // Expired or used reset/invite links are useless after 30 days
    prisma.accountToken.deleteMany({
      where: { OR: [{ expiresAt: { lt: shortCutoff } }, { usedAt: { lt: shortCutoff } }] },
    }),
    // Stripe stops retrying after 3 days; 30 days of idempotency history is plenty
    prisma.processedWebhookEvent.deleteMany({ where: { createdAt: { lt: shortCutoff } } }),
  ]);

  const result: PruneResult = {
    tokenUsageLogs: tokenUsage.count,
    credentialUsageLogs: credentialUsage.count,
    auditLogs: audit.count,
    accountTokens: accountTokens.count,
    webhookEvents: webhookEvents.count,
  };

  if (Object.values(result).some((n) => n > 0)) {
    await prisma.auditLog.create({
      data: { actorType: "SYSTEM", actorEmail: "maintenance", action: "maintenance.prune", metadata: { ...result } },
    });
  }
  return result;
}
