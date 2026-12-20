import { getSecret, SECRET_NAMES } from "@/lib/secrets";

/**
 * Platform Stripe credentials. Both live only in AWS Secrets Manager, never in the database.
 * A missing or unreadable secret returns null, so callers fail closed (503 or no client).
 */
async function readOptional(name: string): Promise<string | null> {
  try {
    const value = (await getSecret(name)).trim();
    return value || null;
  } catch (err) {
    console.warn(`[Secrets] ${name} is unavailable:`, (err as Error).message);
    return null;
  }
}

export function getPlatformStripeSecretKey(): Promise<string | null> {
  return readOptional(SECRET_NAMES.stripeSecretKey);
}

export function getPlatformWebhookSecret(): Promise<string | null> {
  return readOptional(SECRET_NAMES.stripePlatformWebhookSecret);
}
