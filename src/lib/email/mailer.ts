import nodemailer from "nodemailer";
import { dataStore } from "../data-store";
import { readVendorSecret } from "../vendor-secrets";
import { SECRET_NAMES } from "../secrets";

/**
 * Provider-agnostic SMTP email. Connection settings live in system_settings
 * (editable by admins under Settings → Email), so switching providers
 * (Resend, Postmark, SES, Mailgun, …) is a settings change, not a code change.
 */

export const SMTP_SETTING_KEYS = {
  host: "smtp_host",
  port: "smtp_port",
  secure: "smtp_secure",
  user: "smtp_user",
  password: "smtp_password",
  fromEmail: "smtp_from_email",
  fromName: "smtp_from_name",
} as const;

export interface SmtpConfig {
  host: string;
  port: number;
  /** true = implicit TLS (e.g. 465/2465); false = STARTTLS upgrade (e.g. 587/2587) */
  secure: boolean;
  user: string;
  password: string;
  fromEmail: string;
  fromName: string;
}

export class EmailNotConfiguredError extends Error {
  constructor(missing: string[]) {
    super(`Email is not configured (missing: ${missing.join(", ")}). Set it under Admin → Settings → Email.`);
    this.name = "EmailNotConfiguredError";
  }
}

export async function getSmtpConfig(): Promise<SmtpConfig> {
  const [host, port, secure, user, password, fromEmail, fromName] = await Promise.all([
    dataStore.getSetting(SMTP_SETTING_KEYS.host),
    dataStore.getSetting(SMTP_SETTING_KEYS.port),
    dataStore.getSetting(SMTP_SETTING_KEYS.secure),
    dataStore.getSetting(SMTP_SETTING_KEYS.user),
    readVendorSecret(SECRET_NAMES.smtpPassword),
    dataStore.getSetting(SMTP_SETTING_KEYS.fromEmail),
    dataStore.getSetting(SMTP_SETTING_KEYS.fromName),
  ]);

  const missing = Object.entries({ host, port, fromEmail })
    .filter(([, v]) => !v)
    .map(([k]) => k);
  if (missing.length > 0) throw new EmailNotConfiguredError(missing);

  return {
    host: host!,
    port: Number.parseInt(port!, 10),
    secure: secure !== "false",
    user: user || "",
    password: password || "",
    fromEmail: fromEmail!,
    fromName: fromName || "Daywalker",
  };
}

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

// Test hook: lets the test suite capture outgoing mail instead of opening SMTP connections.
type Outbox = EmailMessage[];
let testOutbox: Outbox | null = null;
export function captureEmailsForTests(): Outbox {
  testOutbox = [];
  return testOutbox;
}

function createTransport(config: SmtpConfig) {
  return nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    requireTLS: !config.secure, // never fall back to plaintext when using STARTTLS ports
    auth: config.user ? { user: config.user, pass: config.password } : undefined,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  });
}

/**
 * Connect and authenticate against the SMTP server without sending anything.
 * Throws EmailNotConfiguredError when settings are missing.
 */
export async function verifySmtp(configOverride?: SmtpConfig): Promise<void> {
  if (testOutbox) return;

  const config = configOverride ?? (await getSmtpConfig());
  const transport = createTransport(config);
  try {
    await transport.verify();
  } finally {
    transport.close();
  }
}

export async function sendEmail(message: EmailMessage, configOverride?: SmtpConfig): Promise<void> {
  if (testOutbox) {
    testOutbox.push(message);
    return;
  }

  const config = configOverride ?? (await getSmtpConfig());
  const transport = createTransport(config);

  try {
    await transport.sendMail({
      from: { name: config.fromName, address: config.fromEmail },
      to: message.to,
      subject: message.subject,
      text: message.text,
      html: message.html,
    });
  } finally {
    transport.close();
  }
}
