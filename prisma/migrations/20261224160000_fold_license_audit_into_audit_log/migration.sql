-- Copies license audit events into the platform audit log, so one audit view covers both.
-- Copy only: the license_audit_events table stays until the next release confirms the admin view reads the copy.
-- Idempotent: ids are prefixed, and rows already copied are skipped.
INSERT INTO "audit_logs" ("id", "actorType", "action", "targetType", "targetId", "metadata", "ipAddress", "createdAt")
SELECT
  'lae_' || e."id",
  'SYSTEM',
  'license.' || e."type",
  CASE WHEN e."license_id" IS NOT NULL THEN 'LICENSE' ELSE 'LICENSE_ACCOUNT' END,
  COALESCE(e."license_id", e."account_id"),
  jsonb_build_object('accountId', e."account_id", 'licenseId', e."license_id", 'deviceId', e."device_id") || COALESCE(e."metadata", '{}'::jsonb),
  e."ip",
  e."created_at"
FROM "license_audit_events" e
ON CONFLICT ("id") DO NOTHING;
