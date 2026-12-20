/**
 * Feature identifiers for licenses. Creators give each feature a display name (shown to buyers) and a
 * `key` (what the application checks). The license carries `<application UUID>:<key>`.
 * See docs/licensing.md, "Features and their identifiers".
 */

export const FEATURE_KEY_MAX_LENGTH = 80;
export const FEATURE_KEY_MAX_SEGMENTS = 4;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SEGMENT_RE = /^[a-z0-9][a-z0-9_-]*$/;

export type FeatureKeyCheck = { ok: true } | { ok: false; reason: string };

export function validateFeatureKey(key: unknown): FeatureKeyCheck {
  if (typeof key !== "string" || key.length === 0) return { ok: false, reason: "required" };
  if (key.length > FEATURE_KEY_MAX_LENGTH) return { ok: false, reason: "too-long" };
  const segments = key.split(":");
  if (segments.length > FEATURE_KEY_MAX_SEGMENTS) return { ok: false, reason: "too-many-segments" };
  if (segments.some((s) => s.length === 0)) return { ok: false, reason: "empty-segment" };
  if (!segments.every((s) => SEGMENT_RE.test(s))) return { ok: false, reason: "invalid-characters" };
  return { ok: true };
}

/** The identifier as it appears in a license's `apps[].features`. */
export function licenseFeatureId(applicationId: string, key: string): string {
  if (!UUID_RE.test(applicationId)) throw new Error("applicationId must be a UUID");
  const check = validateFeatureKey(key);
  if (!check.ok) throw new Error(`invalid feature key: ${check.reason}`);
  return `${applicationId.toLowerCase()}:${key}`;
}

/** Splits a license feature id back into its application and key. Returns null if it isn't well formed. */
export function parseLicenseFeatureId(id: string): { applicationId: string; key: string } | null {
  const applicationId = id.slice(0, 36);
  if (!UUID_RE.test(applicationId) || id[36] !== ":") return null;
  const key = id.slice(37);
  return validateFeatureKey(key).ok ? { applicationId: applicationId.toLowerCase(), key } : null;
}
