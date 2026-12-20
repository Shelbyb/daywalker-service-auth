import { dataStore } from "./data-store";
import { readVendorSecret } from "./vendor-secrets";
import { SECRET_NAMES } from "./secrets";

/**
 * Minimal Twilio Verify client (SMS one-time codes) over fetch, so we don't pull
 * in the full Twilio SDK. Credentials live in system_settings (Settings → Twilio);
 * the auth token is AES-encrypted at rest like the Stripe and SMTP secrets.
 */

export const TWILIO_SETTING_KEYS = {
  accountSid: "twilio_account_sid",
  authToken: "twilio_auth_token",
  verifyServiceSid: "twilio_verify_service_sid",
  enabled: "twilio_enabled",
} as const;

export const ACCOUNT_SID_PATTERN = /^AC[0-9a-fA-F]{32}$/;
export const VERIFY_SERVICE_SID_PATTERN = /^VA[0-9a-fA-F]{32}$/;
const E164_PATTERN = /^\+[1-9]\d{7,14}$/;

const REQUEST_TIMEOUT_MS = 10_000;

export interface TwilioConfig {
  accountSid: string;
  authToken: string;
  verifyServiceSid: string;
}

export class TwilioError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code?: number
  ) {
    super(message);
    this.name = "TwilioError";
  }
}

export function isE164(phone: unknown): phone is string {
  return typeof phone === "string" && E164_PATTERN.test(phone);
}

/** Normalize user input like "+1 (555) 010-9999" to E.164; null if it can't be. */
export function normalizePhone(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const trimmed = input.trim();
  if (!trimmed.startsWith("+")) return null;
  const candidate = "+" + trimmed.slice(1).replace(/[\s().-]/g, "");
  return isE164(candidate) ? candidate : null;
}

/** "+15550109999" -> "+1•••••••9999" */
export function maskPhone(phone: string | null | undefined): string | null {
  if (!phone) return null;
  if (phone.length <= 6) return "•".repeat(phone.length);
  return `${phone.slice(0, 2)}${"•".repeat(phone.length - 6)}${phone.slice(-4)}`;
}

// ---------------------------------------------------------------------------
// Test hook: lets the test suite exercise SMS flows without calling Twilio.
// ---------------------------------------------------------------------------
export interface TwilioTestMock {
  /** Phone numbers a code was "sent" to, in order. */
  sent: string[];
  /** The code every mocked verification accepts. */
  code: string;
  /** Set false to simulate Twilio not being configured. */
  configured: boolean;
}
let testMock: TwilioTestMock | null = null;
export function mockTwilioForTests(): TwilioTestMock {
  testMock = { sent: [], code: "123456", configured: true };
  return testMock;
}

/**
 * Returns the Twilio config, or null when SMS is disabled or incomplete.
 */
export async function getTwilioConfig(): Promise<TwilioConfig | null> {
  if (testMock) {
    return testMock.configured
      ? { accountSid: "AC" + "0".repeat(32), authToken: "test", verifyServiceSid: "VA" + "0".repeat(32) }
      : null;
  }
  const [accountSid, authToken, verifyServiceSid, enabled] = await Promise.all([
    dataStore.getSetting(TWILIO_SETTING_KEYS.accountSid),
    readVendorSecret(SECRET_NAMES.twilioAuthToken),
    dataStore.getSetting(TWILIO_SETTING_KEYS.verifyServiceSid),
    dataStore.getSetting(TWILIO_SETTING_KEYS.enabled),
  ]);
  if (enabled !== "true" || !accountSid || !authToken || !verifyServiceSid) return null;
  return { accountSid, authToken, verifyServiceSid };
}

export async function isSmsAvailable(): Promise<boolean> {
  return (await getTwilioConfig()) !== null;
}

async function twilioRequest<T>(
  config: TwilioConfig,
  url: string,
  options: { method?: "GET" | "POST"; form?: Record<string, string> } = {}
): Promise<T> {
  const auth = Buffer.from(`${config.accountSid}:${config.authToken}`).toString("base64");
  let res: Response;
  try {
    res = await fetch(url, {
      method: options.method ?? "GET",
      headers: {
        Authorization: `Basic ${auth}`,
        Accept: "application/json",
        ...(options.form ? { "Content-Type": "application/x-www-form-urlencoded" } : {}),
      },
      body: options.form ? new URLSearchParams(options.form).toString() : undefined,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (err) {
    const timedOut = (err as Error).name === "TimeoutError";
    throw new TwilioError(timedOut ? "Twilio request timed out" : "Could not reach Twilio", 0);
  }

  const data = (await res.json().catch(() => ({}))) as { message?: string; code?: number };
  if (!res.ok) {
    // Twilio error bodies don't echo credentials, but cap the length anyway
    const message = typeof data.message === "string" ? data.message.slice(0, 200) : `HTTP ${res.status}`;
    throw new TwilioError(message, res.status, data.code);
  }
  return data as T;
}

async function requireConfig(): Promise<TwilioConfig> {
  const config = await getTwilioConfig();
  if (!config) throw new TwilioError("SMS verification is not configured", 503);
  return config;
}

/**
 * Map a failed send/check to a status code and a message that's safe to show users.
 * https://www.twilio.com/docs/api/errors
 */
export function describeSmsError(err: unknown): { status: number; message: string } {
  if (!(err instanceof TwilioError)) {
    return { status: 502, message: "Could not send the verification code. Please try again." };
  }
  switch (err.code) {
    case 60200:
      return { status: 400, message: "That phone number isn't valid for SMS" };
    case 60202:
    case 60203:
      return { status: 429, message: "Too many verification attempts. Please wait a few minutes and try again." };
    case 60410:
    case 60605:
      return { status: 400, message: "SMS can't be sent to that number. Try a different number or method." };
  }
  if (err.status === 400 || err.status === 503) return { status: err.status, message: err.message };
  return { status: 502, message: "The SMS provider is unavailable. Please try again or use a recovery code." };
}

/** Send an SMS code to `phone` (E.164) via Twilio Verify. */
export async function startSmsVerification(phone: string): Promise<void> {
  if (!isE164(phone)) throw new TwilioError("Phone number must be in E.164 format", 400);
  if (testMock) {
    if (!testMock.configured) throw new TwilioError("SMS verification is not configured", 503);
    testMock.sent.push(phone);
    return;
  }
  const config = await requireConfig();
  await twilioRequest(config, `https://verify.twilio.com/v2/Services/${config.verifyServiceSid}/Verifications`, {
    method: "POST",
    form: { To: phone, Channel: "sms" },
  });
}

/** True when `code` is the pending code for `phone`. */
export async function checkSmsVerification(phone: string, code: string): Promise<boolean> {
  if (!isE164(phone) || !/^\d{4,10}$/.test(code)) return false;
  if (testMock) {
    return testMock.configured && testMock.sent.includes(phone) && code === testMock.code;
  }
  const config = await requireConfig();
  try {
    const result = await twilioRequest<{ status?: string }>(
      config,
      `https://verify.twilio.com/v2/Services/${config.verifyServiceSid}/VerificationCheck`,
      { method: "POST", form: { To: phone, Code: code } }
    );
    return result.status === "approved";
  } catch (err) {
    // 404 = no pending verification (expired, already used, or too many attempts)
    if (err instanceof TwilioError && err.status === 404) return false;
    throw err;
  }
}

export async function fetchAccountStatus(config: TwilioConfig): Promise<{
  status: string;
  friendlyName: string;
  type: string;
}> {
  const data = await twilioRequest<{ status?: string; friendly_name?: string; type?: string }>(
    config,
    `https://api.twilio.com/2010-04-01/Accounts/${config.accountSid}.json`
  );
  return { status: data.status ?? "unknown", friendlyName: data.friendly_name ?? "", type: data.type ?? "" };
}

export async function fetchVerifyService(config: TwilioConfig): Promise<{
  friendlyName: string;
  codeLength: number | null;
}> {
  const data = await twilioRequest<{ friendly_name?: string; code_length?: number }>(
    config,
    `https://verify.twilio.com/v2/Services/${config.verifyServiceSid}`
  );
  return { friendlyName: data.friendly_name ?? "", codeLength: data.code_length ?? null };
}

/**
 * Raw (possibly incomplete / disabled) settings, for admin screens and the status page.
 */
export async function getTwilioSettings() {
  const [accountSid, authToken, verifyServiceSid, enabled] = await Promise.all([
    dataStore.getSetting(TWILIO_SETTING_KEYS.accountSid),
    readVendorSecret(SECRET_NAMES.twilioAuthToken),
    dataStore.getSetting(TWILIO_SETTING_KEYS.verifyServiceSid),
    dataStore.getSetting(TWILIO_SETTING_KEYS.enabled),
  ]);
  return {
    accountSid: accountSid || "",
    authToken: authToken || "",
    verifyServiceSid: verifyServiceSid || "",
    enabled: enabled === "true",
  };
}
