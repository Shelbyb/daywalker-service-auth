/**
 * Features an application offers. displayName and description are shown to buyers; key is what the
 * application checks in its own code (e.g. "appname:premium:ai") and is never shown to buyers.
 */

export const MAX_FEATURES = 50;
const MAX_NAME = 80;
const MAX_DESCRIPTION = 300;
const KEY_PATTERN = /^[a-z0-9][a-z0-9:_.-]{0,118}[a-z0-9]$/;

export type FeatureInput = { displayName: string; description: string; key: string; sortOrder: number };

export function validateFeatures(input: unknown): { ok: true; features: FeatureInput[] } | { ok: false; message: string } {
  if (!Array.isArray(input)) return { ok: false, message: "features must be a list" };
  if (input.length > MAX_FEATURES) return { ok: false, message: `An application can list up to ${MAX_FEATURES} features` };

  const seen = new Set<string>();
  const features: FeatureInput[] = [];
  for (const [index, raw] of input.entries()) {
    if (!raw || typeof raw !== "object") return { ok: false, message: `Feature ${index + 1} is malformed` };
    const item = raw as Record<string, unknown>;
    const displayName = typeof item.displayName === "string" ? item.displayName.trim() : "";
    const description = typeof item.description === "string" ? item.description.trim() : "";
    const key = typeof item.key === "string" ? item.key.trim() : "";
    if (!displayName || displayName.length > MAX_NAME) return { ok: false, message: `Feature ${index + 1} needs a name up to ${MAX_NAME} characters` };
    if (description.length > MAX_DESCRIPTION) return { ok: false, message: `Feature ${index + 1} description is over ${MAX_DESCRIPTION} characters` };
    if (!KEY_PATTERN.test(key)) return { ok: false, message: `Feature ${index + 1} key may use lowercase letters, digits, ':', '_', '.' and '-'` };
    if (seen.has(key)) return { ok: false, message: `Feature key "${key}" is listed more than once` };
    seen.add(key);
    features.push({ displayName, description, key, sortOrder: index });
  }
  return { ok: true, features };
}
