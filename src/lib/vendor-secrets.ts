import { getSecret, putSecret, SECRET_NAMES } from "@/lib/secrets";
import { dataStore } from "@/lib/data-store";

/** Fields inside the one vendor secret (SECRET_NAMES.vendors). */
export const VENDOR_FIELDS = {
  smtpPassword: "smtp_password",
  twilioAuthToken: "twilio_auth_token",
} as const;
export type VendorField = (typeof VENDOR_FIELDS)[keyof typeof VENDOR_FIELDS];

async function readVendorMap(): Promise<Record<string, unknown>> {
  const raw = await getSecret(SECRET_NAMES.vendors);
  const parsed: unknown = JSON.parse(raw);
  return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
}

/**
 * Vendor credentials (SMTP password, Twilio auth token) live only in one AWS Secrets Manager secret.
 * Non-secret vendor settings stay in system_settings. A missing or unreadable field reads as null,
 * so callers fail closed as if the credential were not configured.
 */
export async function readVendorSecret(field: VendorField): Promise<string | null> {
  try {
    const value = await readVendorMap();
    const entry = value[field];
    return typeof entry === "string" && entry.trim() ? entry.trim() : null;
  } catch (err) {
    console.warn(`[Secrets] vendor field ${field} is unavailable:`, (err as Error).message);
    return null;
  }
}

/**
 * Stores one vendor credential in the shared vendor secret and removes any older copy from the database.
 * Throws if the secret can't be written, so the admin sees the failure instead of a silent loss.
 */
export async function storeVendorSecret(field: VendorField, value: string, legacySettingKey: string): Promise<void> {
  let current: Record<string, unknown> = {};
  try {
    current = await readVendorMap();
  } catch {
    // Secret not created yet: start a new map.
  }
  await putSecret(SECRET_NAMES.vendors, JSON.stringify({ ...current, [field]: value }));
  await dataStore.deleteSetting(legacySettingKey);
}
