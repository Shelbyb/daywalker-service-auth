import { dataStore, type ServiceData } from "./data-store";

export const SIGNUP_ENABLED_SETTING = "signup_enabled";

/** Public self-signup is off unless an admin turns it on. */
export async function isSignupEnabled(): Promise<boolean> {
  return (await dataStore.getSetting(SIGNUP_ENABLED_SETTING)) === "true";
}

export async function setSignupEnabled(enabled: boolean): Promise<void> {
  await dataStore.setSetting(SIGNUP_ENABLED_SETTING, enabled ? "true" : "false", {
    isEncrypted: false,
    description: "Allow anyone to create an account at /signup",
  });
}

export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const NAME_MAX_LENGTH = 100;

const SERVICE_SLUG_PATTERN = /^[a-z0-9_-]{1,100}$/;

/** Same wording for missing, hidden (DRAFT/TESTING), and deactivated services, so none can be discovered. */
export const SIGNUP_SERVICE_UNAVAILABLE = "This signup link is for a service that isn't available. Check the link or sign up without it.";

export type SignupServiceResult =
  | { ok: true; service: ServiceData; tierId: string | null }
  | { ok: false; message: string };

/**
 * Can a brand-new account be granted this service at signup? New accounts land on the
 * default tier, so this applies the same rules an admin grant and token creation would:
 * the service must be ACTIVE (LIVE, not deactivated or archived), and an exclusive-tier
 * service must be included in the default tier.
 */
export async function resolveSignupService(rawSlug: unknown): Promise<SignupServiceResult> {
  const slug = typeof rawSlug === "string" ? rawSlug.toLowerCase().trim() : "";
  if (!SERVICE_SLUG_PATTERN.test(slug)) return { ok: false, message: SIGNUP_SERVICE_UNAVAILABLE };

  const service = await dataStore.getServiceBySlug(slug);
  if (!service || service.deletedAt || service.status !== "ACTIVE") {
    return { ok: false, message: SIGNUP_SERVICE_UNAVAILABLE };
  }

  const defaultTier = await dataStore.getDefaultTier();
  if (service.isExclusiveTier && !defaultTier?.services?.some((s) => s.id === service.id)) {
    return {
      ok: false,
      message: `${service.name} requires an upgraded plan, so it can't be added at signup. Create an account, then upgrade to get access.`,
    };
  }

  return { ok: true, service, tierId: defaultTier?.id ?? null };
}
