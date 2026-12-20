import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { dataStore } from "@/lib/data-store";
import { recordAudit } from "@/lib/audit";
import { SMTP_SETTING_KEYS, getSmtpConfig, sendEmail } from "@/lib/email/mailer";
import { testEmail } from "@/lib/email/templates";
import { readVendorSecret, storeVendorSecret } from "@/lib/vendor-secrets";
import { SECRET_NAMES } from "@/lib/secrets";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function GET(request: Request) {
  const adminAuth = await requireAdmin(request, "settings:read");
  if (adminAuth.response) return adminAuth.response;

  const all = await dataStore.getAllSettings();
  const get = (k: string) => all[k]?.value || "";
  return NextResponse.json({
    success: true,
    settings: {
      smtp_host: get(SMTP_SETTING_KEYS.host),
      smtp_port: get(SMTP_SETTING_KEYS.port),
      smtp_secure: get(SMTP_SETTING_KEYS.secure) !== "false",
      smtp_user: get(SMTP_SETTING_KEYS.user),
      smtp_has_password: Boolean(await readVendorSecret(SECRET_NAMES.smtpPassword)),
      smtp_from_email: get(SMTP_SETTING_KEYS.fromEmail),
      smtp_from_name: get(SMTP_SETTING_KEYS.fromName),
    },
  });
}

/**
 * Save SMTP settings, or `{ action: "test", to? }` to send a test email
 * (defaults to the signed-in admin's address).
 */
export async function POST(request: Request) {
  const adminAuth = await requireAdmin(request, "settings:write");
  if (adminAuth.response) return adminAuth.response;

  const body = await request.json().catch(() => ({}));

  if (body.action === "test") {
    const to = typeof body.to === "string" && body.to ? body.to.trim() : adminAuth.user.email;
    if (!EMAIL_RE.test(to)) {
      return NextResponse.json({ success: false, message: "Invalid recipient email" }, { status: 400 });
    }
    try {
      const config = await getSmtpConfig();
      await sendEmail(testEmail(to, `${config.host}:${config.port}`), config);
      await recordAudit({ action: "settings.email.test", auth: adminAuth.auth, metadata: { to }, request });
      return NextResponse.json({ success: true, message: `Test email sent to ${to}` });
    } catch (err) {
      return NextResponse.json(
        { success: false, message: `Sending failed: ${(err as Error).message}` },
        { status: 400 }
      );
    }
  }

  const { smtp_host, smtp_port, smtp_secure, smtp_user, smtp_password, smtp_from_email, smtp_from_name } = body;

  if (smtp_host !== undefined && (typeof smtp_host !== "string" || !/^[a-z0-9.-]+$/i.test(smtp_host.trim()))) {
    return NextResponse.json({ error: "Bad Request", message: "Invalid SMTP host" }, { status: 400 });
  }
  const port = smtp_port !== undefined ? Number(smtp_port) : undefined;
  if (port !== undefined && (!Number.isInteger(port) || port < 1 || port > 65535)) {
    return NextResponse.json({ error: "Bad Request", message: "SMTP port must be 1–65535" }, { status: 400 });
  }
  if (smtp_from_email !== undefined && !EMAIL_RE.test(String(smtp_from_email).trim())) {
    return NextResponse.json({ error: "Bad Request", message: "Invalid From email address" }, { status: 400 });
  }

  const changed: string[] = [];
  const save = async (key: string, value: string, isEncrypted = false, description?: string) => {
    await dataStore.setSetting(key, value, { isEncrypted, description });
    changed.push(key);
  };

  if (smtp_host !== undefined) await save(SMTP_SETTING_KEYS.host, smtp_host.trim(), false, "SMTP server hostname");
  if (port !== undefined) await save(SMTP_SETTING_KEYS.port, String(port), false, "SMTP server port");
  if (smtp_secure !== undefined)
    await save(SMTP_SETTING_KEYS.secure, String(Boolean(smtp_secure)), false, "Implicit TLS (true) or STARTTLS (false)");
  if (smtp_user !== undefined) await save(SMTP_SETTING_KEYS.user, String(smtp_user).trim(), false, "SMTP username");
  if (typeof smtp_password === "string" && smtp_password.length > 0) {
    // Secrets Manager only; the old database copy is removed. The name is logged, never the value.
    await storeVendorSecret(SECRET_NAMES.smtpPassword, smtp_password, SMTP_SETTING_KEYS.password);
    changed.push("smtp_password");
  }
  if (smtp_from_email !== undefined)
    await save(SMTP_SETTING_KEYS.fromEmail, String(smtp_from_email).trim(), false, "Sender email address");
  if (smtp_from_name !== undefined)
    await save(SMTP_SETTING_KEYS.fromName, String(smtp_from_name).trim(), false, "Sender display name");

  await recordAudit({ action: "settings.email.update", auth: adminAuth.auth, metadata: { changed }, request });
  return NextResponse.json({ success: true, message: "Email settings saved." });
}
