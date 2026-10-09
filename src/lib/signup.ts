import { dataStore } from "./data-store";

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
