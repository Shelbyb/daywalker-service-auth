import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { dataStore } from "@/lib/data-store";
import { recordAudit } from "@/lib/audit";
import {
  RETENTION_SETTING_KEYS,
  RETENTION_LIMITS,
  getRetentionSettings,
  pruneOldData,
} from "@/lib/maintenance";

export async function GET(request: Request) {
  const adminAuth = await requireAdmin(request, "settings:read");
  if (adminAuth.response) return adminAuth.response;

  const retention = await getRetentionSettings();
  return NextResponse.json({
    success: true,
    settings: { usage_log_retention_days: retention.usageLogs, audit_log_retention_days: retention.auditLogs },
  });
}

/**
 * Save retention periods, or `{ action: "prune" }` to run cleanup now.
 */
export async function POST(request: Request) {
  const adminAuth = await requireAdmin(request, "settings:write");
  if (adminAuth.response) return adminAuth.response;

  const body = await request.json().catch(() => ({}));

  if (body.action === "prune") {
    const result = await pruneOldData();
    await recordAudit({ action: "settings.retention.prune", auth: adminAuth.auth, metadata: { ...result }, request });
    return NextResponse.json({ success: true, message: "Cleanup complete", result });
  }

  const updates: Array<[string, unknown]> = [
    [RETENTION_SETTING_KEYS.usageLogs, body.usage_log_retention_days],
    [RETENTION_SETTING_KEYS.auditLogs, body.audit_log_retention_days],
  ];
  for (const [key, value] of updates) {
    if (value === undefined) continue;
    const days = Number(value);
    if (!Number.isInteger(days) || days < RETENTION_LIMITS.min || days > RETENTION_LIMITS.max) {
      return NextResponse.json(
        {
          error: "Bad Request",
          message: `Retention must be a whole number of days between ${RETENTION_LIMITS.min} and ${RETENTION_LIMITS.max}`,
        },
        { status: 400 }
      );
    }
  }
  for (const [key, value] of updates) {
    if (value === undefined) continue;
    await dataStore.setSetting(key, String(Number(value)), {
      isEncrypted: false,
      description: "Retention period in days",
    });
  }

  await recordAudit({
    action: "settings.retention.update",
    auth: adminAuth.auth,
    metadata: {
      usage_log_retention_days: body.usage_log_retention_days,
      audit_log_retention_days: body.audit_log_retention_days,
    },
    request,
  });
  return NextResponse.json({ success: true, message: "Retention settings saved." });
}
