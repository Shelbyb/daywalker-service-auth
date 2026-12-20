import { getSecret, putSecret } from "@/lib/secrets";
import { dataStore } from "@/lib/data-store";

/**
 * Vendor credentials (SMTP password, Twilio auth token) live only in AWS Secrets Manager.
 * Non-secret vendor settings stay in system_settings. A missing or unreadable secret reads as null,
 * so callers fail closed as if the credential were not configured.
 */
export async function readVendorSecret(name: string): Promise<string | null> {
  try {
    const value = (await getSecret(name)).trim();
    return value || null;
  } catch (err) {
    console.warn(`[Secrets] ${name} is unavailable:`, (err as Error).message);
    return null;
  }
}

/**
 * Stores a vendor credential in Secrets Manager and removes any older copy from the database.
 * Throws if the secret can't be written, so the admin sees the failure instead of a silent loss.
 */
export async function storeVendorSecret(name: string, value: string, legacySettingKey: string): Promise<void> {
  await putSecret(name, value);
  await dataStore.deleteSetting(legacySettingKey);
}
