import type { EmailMessage } from "./mailer";
import { getAppUrl } from "../env";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function layout(title: string, bodyHtml: string): string {
  return `<!doctype html>
<html><body style="margin:0;background:#0f172a;font-family:-apple-system,Segoe UI,Roboto,sans-serif;color:#e2e8f0">
  <table width="100%" cellpadding="0" cellspacing="0" style="padding:32px 16px"><tr><td align="center">
    <table width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#1e293b;border:1px solid #334155;border-radius:12px;padding:32px">
      <tr><td>
        <div style="margin-bottom:16px">
          <img src="${escapeHtml(getAppUrl())}/brand/logo-128.png" width="48" height="48" alt="Daywalker" style="vertical-align:middle;border:0">
          <span style="font-size:18px;font-weight:700;color:#fff;vertical-align:middle;margin-left:8px">Service<span style="color:#818cf8">Auth</span></span>
        </div>
        <h1 style="font-size:20px;color:#fff;margin:0 0 16px">${escapeHtml(title)}</h1>
        ${bodyHtml}
      </td></tr>
    </table>
  </td></tr></table>
</body></html>`;
}

function button(url: string, label: string): string {
  return `<p style="margin:24px 0"><a href="${escapeHtml(url)}" style="display:inline-block;background:#4f46e5;color:#fff;text-decoration:none;font-weight:600;padding:12px 20px;border-radius:8px">${escapeHtml(label)}</a></p>
<p style="font-size:12px;color:#94a3b8;word-break:break-all">Or paste this link into your browser:<br>${escapeHtml(url)}</p>`;
}

export function passwordResetEmail(to: string, url: string, expiresMinutes: number): EmailMessage {
  return {
    to,
    subject: "Reset your ServiceAuth password",
    text: `We received a request to reset the password for ${to}.\n\nReset it here (link expires in ${expiresMinutes} minutes):\n${url}\n\nIf you didn't request this, you can ignore this email; your password won't change.`,
    html: layout(
      "Reset your password",
      `<p style="line-height:1.6">We received a request to reset the password for <strong>${escapeHtml(to)}</strong>. This link expires in ${expiresMinutes} minutes and can be used once.</p>
${button(url, "Reset password")}
<p style="font-size:13px;color:#94a3b8">If you didn't request this, you can ignore this email; your password won't change.</p>`
    ),
  };
}

export function inviteEmail(to: string, url: string, invitedBy: string | null, expiresDays: number): EmailMessage {
  const who = invitedBy ? `${invitedBy} has invited you` : "You've been invited";
  return {
    to,
    subject: "You're invited to ServiceAuth",
    text: `${who} to ServiceAuth.\n\nSet your password to activate your account (link expires in ${expiresDays} days):\n${url}`,
    html: layout(
      "You're invited",
      `<p style="line-height:1.6">${escapeHtml(who)} to ServiceAuth. Set a password to activate your account <strong>${escapeHtml(to)}</strong>. This link expires in ${expiresDays} days.</p>
${button(url, "Set your password")}`
    ),
  };
}

export function testEmail(to: string, host: string): EmailMessage {
  return {
    to,
    subject: "ServiceAuth test email",
    text: `This is a test email from ServiceAuth sent via ${host}. Your email settings are working.`,
    html: layout(
      "Email is working",
      `<p style="line-height:1.6">This is a test email sent via <strong>${escapeHtml(host)}</strong>. Your SMTP settings are working.</p>`
    ),
  };
}
