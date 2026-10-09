import { prisma } from "../prisma";
import { valkey, getIsValkeyConnected } from "../valkey";
import { dataStore } from "../data-store";
import { getStripe, stripeModeFromKey } from "../stripe";
import { verifySmtp, getSmtpConfig, EmailNotConfiguredError } from "../email/mailer";
import { getTwilioSettings, fetchAccountStatus, fetchVerifyService } from "../twilio";

/**
 * Health of third-party integrations and backing services, for the admin
 * System Status page. Deliberately separate from /api/health: a Stripe or
 * Twilio outage must not fail the platform's load-balancer health check.
 */

export type IntegrationState = "operational" | "degraded" | "down" | "not_configured";
export type IntegrationId = "database" | "valkey" | "stripe" | "email" | "twilio";

export interface IntegrationStatus {
  id: IntegrationId;
  name: string;
  state: IntegrationState;
  latencyMs: number | null;
  message: string;
  details: Record<string, string | number | boolean | null>;
  checkedAt: string;
}

export interface StatusReport {
  overall: IntegrationState;
  checkedAt: string;
  cached: boolean;
  integrations: IntegrationStatus[];
}

type CheckResult = Pick<IntegrationStatus, "state" | "message"> & {
  details?: IntegrationStatus["details"];
};

export const CHECK_TIMEOUT_MS = 5_000;
const CACHE_KEY = "integration-status:v1";

const INTEGRATION_NAMES: Record<IntegrationId, string> = {
  database: "Database (PostgreSQL)",
  valkey: "Cache & Rate Limits (Valkey)",
  stripe: "Payments (Stripe)",
  email: "Email (SMTP)",
  twilio: "SMS Two-Factor (Twilio)",
};
const CACHE_TTL_SECONDS = 60;

/**
 * Strip anything that looks like a credential out of an error message before it
 * reaches the browser.
 */
export function sanitizeErrorMessage(message: unknown): string {
  const text = typeof message === "string" ? message : String(message ?? "Unknown error");
  return text
    .replace(/\b(sk|rk|pk)_(test|live)_[A-Za-z0-9]+/g, "$1_$2_[redacted]")
    .replace(/\bwhsec_[A-Za-z0-9]+/g, "whsec_[redacted]")
    .replace(/\b(AC|SK|VA)[0-9a-fA-F]{32}\b/g, "$1[redacted]")
    .replace(/\/\/[^/\s:@]+:[^@\s]+@/g, "//[redacted]@")
    .replace(/(password|token|secret|key)=\S+/gi, "$1=[redacted]")
    .slice(0, 300);
}

/**
 * Run one check with a timeout. Never throws: failures and timeouts become `down`.
 */
export async function runCheck(
  id: IntegrationId,
  fn: () => Promise<CheckResult>,
  timeoutMs: number = CHECK_TIMEOUT_MS
): Promise<IntegrationStatus> {
  const started = Date.now();
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Timed out after ${Math.round(timeoutMs / 1000)}s`)), timeoutMs);
  });

  let result: CheckResult;
  try {
    result = await Promise.race([fn(), timeout]);
  } catch (err) {
    result = { state: "down", message: sanitizeErrorMessage((err as Error)?.message ?? err) };
  } finally {
    clearTimeout(timer);
  }

  return {
    id,
    name: INTEGRATION_NAMES[id],
    state: result.state,
    // Latency is meaningless when nothing was contacted
    latencyMs: result.state === "not_configured" ? null : Date.now() - started,
    message: result.message,
    details: result.details ?? {},
    checkedAt: new Date().toISOString(),
  };
}

export function checkDatabase(): Promise<IntegrationStatus> {
  return runCheck("database", async () => {
    await prisma.$queryRaw`SELECT 1`;
    return { state: "operational", message: "Connected" };
  });
}

export function checkValkey(): Promise<IntegrationStatus> {
  return runCheck("valkey", async () => {
    if (!getIsValkeyConnected()) {
      return {
        state: "degraded",
        message: "Not connected. Rate limits fall back to per-instance memory.",
        details: { status: valkey.status },
      };
    }
    await valkey.ping();
    return { state: "operational", message: "Connected", details: { status: valkey.status } };
  });
}

export function checkStripe(): Promise<IntegrationStatus> {
  return runCheck("stripe", async () => {
    const [secretKey, webhookSecret] = await Promise.all([
      dataStore.getSetting("stripe_secret_key"),
      dataStore.getSetting("stripe_webhook_secret"),
    ]);
    const stripe = await getStripe();
    if (!stripe) {
      return {
        state: "not_configured",
        message: secretKey ? "The saved secret key isn't a valid Stripe key" : "No Stripe secret key configured",
      };
    }

    const mode = stripeModeFromKey(secretKey);
    const hasWebhookSecret = Boolean(webhookSecret && webhookSecret.startsWith("whsec_"));
    const balance = await stripe.balance.retrieve();
    const details = {
      mode,
      livemode: balance.livemode,
      webhookSecretConfigured: hasWebhookSecret,
    };

    if (!hasWebhookSecret) {
      return {
        state: "degraded",
        message: "API reachable, but no webhook signing secret is set, so subscription events will be rejected",
        details,
      };
    }
    return { state: "operational", message: `API reachable (${mode} mode)`, details };
  });
}

export function checkEmail(): Promise<IntegrationStatus> {
  return runCheck("email", async () => {
    let host: string;
    let port: number;
    try {
      const config = await getSmtpConfig();
      host = config.host;
      port = config.port;
      await verifySmtp(config);
    } catch (err) {
      if (err instanceof EmailNotConfiguredError) {
        return { state: "not_configured", message: "SMTP host, port, or From address is missing" };
      }
      throw err;
    }
    return {
      state: "operational",
      message: "SMTP server accepted the connection and credentials",
      details: { host, port, provider: /resend/i.test(host) ? "Resend" : null },
    };
  });
}

export function checkTwilio(): Promise<IntegrationStatus> {
  return runCheck("twilio", async () => {
    const s = await getTwilioSettings();
    const missing = [
      !s.accountSid && "Account SID",
      !s.authToken && "Auth Token",
      !s.verifyServiceSid && "Verify Service SID",
    ].filter(Boolean) as string[];

    const smsUsers = await prisma.user.count({ where: { smsMfaEnabled: true, deletedAt: null } });
    const lockoutNote = smsUsers > 0 ? ` ${smsUsers} SMS-enrolled user(s) must use recovery codes until this is fixed.` : "";

    if (missing.length === 3) {
      return {
        state: smsUsers > 0 ? "down" : "not_configured",
        message: `Twilio is not configured.${lockoutNote}`,
        details: { enabled: s.enabled, smsEnrolledUsers: smsUsers },
      };
    }
    if (missing.length > 0) {
      return {
        state: smsUsers > 0 ? "down" : "not_configured",
        message: `Missing ${missing.join(", ")}.${lockoutNote}`,
        details: { enabled: s.enabled, smsEnrolledUsers: smsUsers },
      };
    }

    const config = { accountSid: s.accountSid, authToken: s.authToken, verifyServiceSid: s.verifyServiceSid };
    const [account, service] = await Promise.all([fetchAccountStatus(config), fetchVerifyService(config)]).catch(
      (err) => {
        throw new Error(`${sanitizeErrorMessage((err as Error).message)}.${lockoutNote}`);
      }
    );
    const details = {
      enabled: s.enabled,
      accountStatus: account.status,
      accountType: account.type || null,
      verifyService: service.friendlyName || null,
      smsEnrolledUsers: smsUsers,
    };

    if (account.status !== "active") {
      return { state: "down", message: `Twilio account is ${account.status}.${lockoutNote}`, details };
    }
    if (!s.enabled) {
      return {
        state: smsUsers > 0 ? "degraded" : "operational",
        message: `Credentials are valid, but SMS two-factor is turned off.${lockoutNote}`,
        details,
      };
    }
    return { state: "operational", message: `Verify service "${service.friendlyName}" reachable`, details };
  });
}

const STATE_SEVERITY: Record<IntegrationState, number> = {
  not_configured: 0,
  operational: 1,
  degraded: 2,
  down: 3,
};

export function overallState(integrations: IntegrationStatus[]): IntegrationState {
  return integrations.reduce<IntegrationState>(
    (worst, i) => (STATE_SEVERITY[i.state] > STATE_SEVERITY[worst] ? i.state : worst),
    "operational"
  );
}

// Per-instance fallback when Valkey isn't available
let memoryCache: { report: StatusReport; expiresAt: number } | null = null;

async function readCache(): Promise<StatusReport | null> {
  if (getIsValkeyConnected()) {
    try {
      const raw = await valkey.get(CACHE_KEY);
      return raw ? (JSON.parse(raw) as StatusReport) : null;
    } catch {
      // fall through to memory
    }
  }
  return memoryCache && memoryCache.expiresAt > Date.now() ? memoryCache.report : null;
}

async function writeCache(report: StatusReport): Promise<void> {
  memoryCache = { report, expiresAt: Date.now() + CACHE_TTL_SECONDS * 1000 };
  if (getIsValkeyConnected()) {
    try {
      await valkey.set(CACHE_KEY, JSON.stringify(report), "EX", CACHE_TTL_SECONDS);
    } catch {
      // memory cache still holds it
    }
  }
}

const CHECKS: Array<{ id: IntegrationId; run: () => Promise<IntegrationStatus> }> = [
  { id: "database", run: checkDatabase },
  { id: "valkey", run: checkValkey },
  { id: "stripe", run: checkStripe },
  { id: "email", run: checkEmail },
  { id: "twilio", run: checkTwilio },
];

/**
 * Run every check in parallel. Results are cached for 60s; pass `refresh` to bypass.
 */
export async function getIntegrationStatus(options: { refresh?: boolean } = {}): Promise<StatusReport> {
  if (!options.refresh) {
    const cached = await readCache();
    if (cached) return { ...cached, cached: true };
  }

  const settled = await Promise.allSettled(CHECKS.map((c) => c.run()));
  const integrations = settled.map((r, i): IntegrationStatus =>
    r.status === "fulfilled"
      ? r.value
      : {
          id: CHECKS[i].id,
          name: INTEGRATION_NAMES[CHECKS[i].id],
          state: "down",
          latencyMs: null,
          message: sanitizeErrorMessage((r.reason as Error)?.message ?? r.reason),
          details: {},
          checkedAt: new Date().toISOString(),
        }
  );

  const report: StatusReport = {
    overall: overallState(integrations),
    checkedAt: new Date().toISOString(),
    cached: false,
    integrations,
  };
  await writeCache(report);
  return report;
}
