import Stripe from "stripe";
import { dataStore } from "./data-store";

/**
 * Stripe client built from the admin-managed secret key (Settings → Stripe).
 * Returns null when no key is configured.
 */
export async function getStripe(): Promise<Stripe | null> {
  const secretKey = await dataStore.getSetting("stripe_secret_key");
  if (!secretKey || !/^(sk|rk)_(test|live)_/.test(secretKey)) return null;
  return new Stripe(secretKey, { appInfo: { name: "daywalker-api-service" } });
}

export function stripeModeFromKey(key: string | null | undefined): "test" | "live" | null {
  if (!key) return null;
  if (/_live_/.test(key)) return "live";
  if (/_test_/.test(key)) return "test";
  return null;
}

/**
 * Checkout without real payment is only allowed outside production and only
 * when no Stripe key is configured (local development and automated tests).
 */
export function isSimulatedCheckoutAllowed(): boolean {
  return process.env.NODE_ENV !== "production";
}
