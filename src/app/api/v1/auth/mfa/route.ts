import { NextResponse } from "next/server";
import QRCode from "qrcode";
import { prisma } from "@/lib/prisma";
import { getAuthUser, comparePassword, createSessionResponse } from "@/lib/auth";
import { checkRateLimit } from "@/lib/rate-limit";
import { maskPhone, isSmsAvailable } from "@/lib/twilio";
import { recordAudit } from "@/lib/audit";
import { encryptData, decryptData } from "@/lib/encryption";
import {
  generateTotpSecret,
  verifyTotp,
  buildOtpAuthUri,
  generateRecoveryCodes,
  hashRecoveryCode,
} from "@/lib/totp";

const ISSUER = "Daywalker ServiceAuth";

function badRequest(message: string) {
  return NextResponse.json({ error: "Bad Request", message }, { status: 400 });
}

/**
 * Two-factor status for the signed-in user.
 */
export async function GET(request: Request) {
  const authUser = await getAuthUser(request);
  if (!authUser) {
    return NextResponse.json({ error: "Unauthorized", message: "Authentication required" }, { status: 401 });
  }
  const user = await prisma.user.findUnique({
    where: { id: authUser.id },
    select: { mfaEnabled: true, mfaRecoveryCodes: true, smsMfaEnabled: true, phoneNumber: true, emailMfaEnabled: true },
  });
  const anyMfa = Boolean(user?.mfaEnabled || user?.smsMfaEnabled);
  return NextResponse.json({
    success: true,
    // mfaEnabled = authenticator app (TOTP); smsMfaEnabled = Twilio SMS
    mfaEnabled: Boolean(user?.mfaEnabled),
    smsMfaEnabled: Boolean(user?.smsMfaEnabled),
    emailMfaEnabled: Boolean(user?.emailMfaEnabled),
    maskedPhone: user?.smsMfaEnabled ? maskPhone(user.phoneNumber) : null,
    smsAvailable: await isSmsAvailable(),
    recoveryCodesRemaining: anyMfa ? user!.mfaRecoveryCodes.length : 0,
  });
}

/**
 * Actions:
 *  - setup:       start enrollment; returns a new secret + QR code (not active until "enable")
 *  - enable:      { code } confirm the authenticator works; returns one-time recovery codes
 *  - disable:     { password, code } turn MFA off (code may be a recovery code)
 *  - regenerate:  { password, code } replace recovery codes
 */
export async function POST(request: Request) {
  try {
    const authUser = await getAuthUser(request);
    if (!authUser) {
      return NextResponse.json({ error: "Unauthorized", message: "Authentication required" }, { status: 401 });
    }

    const limit = await checkRateLimit(`mfa-manage:${authUser.id}`, 10, 15 * 60);
    if (!limit.allowed) {
      return NextResponse.json(
        { error: "Too Many Requests", message: "Too many attempts. Please try again later." },
        { status: 429, headers: { "Retry-After": String(limit.retryAfter ?? 900) } }
      );
    }

    const body = await request.json().catch(() => ({}));
    const { action, code, password } = body as { action?: string; code?: string; password?: string };

    const user = await prisma.user.findFirst({ where: { id: authUser.id, deletedAt: null } });
    if (!user) {
      return NextResponse.json({ error: "Unauthorized", message: "Account not found" }, { status: 401 });
    }

    if (action === "email-enable" || action === "email-disable") {
      if (typeof password !== "string" || !(await comparePassword(password, user.passwordHash))) {
        return badRequest("Password is incorrect");
      }
      const enable = action === "email-enable";
      if (enable === user.emailMfaEnabled) {
        return badRequest(enable ? "Email sign-in is already enabled" : "Email sign-in is not enabled");
      }
      await prisma.user.update({ where: { id: user.id }, data: { emailMfaEnabled: enable } });
      await recordAudit({ action: enable ? "auth.mfa.email.enable" : "auth.mfa.email.disable", auth: { user: authUser }, request });
      return NextResponse.json({ success: true, emailMfaEnabled: enable });
    }

    if (action === "setup") {
      if (user.mfaEnabled) return badRequest("Two-factor authentication is already enabled");
      const secret = generateTotpSecret();
      await prisma.user.update({
        where: { id: user.id },
        data: { mfaSecret: encryptData(secret), mfaLastUsedStep: null },
      });
      const otpauthUri = buildOtpAuthUri(secret, user.email, ISSUER);
      const qrCodeDataUrl = await QRCode.toDataURL(otpauthUri, { margin: 1, width: 220 });
      return NextResponse.json({ success: true, secret, otpauthUri, qrCodeDataUrl });
    }

    if (action === "enable") {
      if (user.mfaEnabled) return badRequest("Two-factor authentication is already enabled");
      if (!user.mfaSecret) return badRequest("Start setup first");
      const step = typeof code === "string" ? verifyTotp(decryptData(user.mfaSecret), code) : null;
      if (step === null) return badRequest("Invalid code. Check your authenticator app and try again.");

      // Recovery codes are shared with SMS: only issue a set if the user doesn't have one
      const recoveryCodes = user.mfaRecoveryCodes.length === 0 ? generateRecoveryCodes() : null;
      const updated = await prisma.user.update({
        where: { id: user.id },
        data: {
          mfaEnabled: true,
          mfaLastUsedStep: step,
          ...(recoveryCodes ? { mfaRecoveryCodes: recoveryCodes.map(hashRecoveryCode) } : {}),
          // Sign out sessions that were established without the second factor
          sessionVersion: { increment: 1 },
        },
      });
      await recordAudit({ action: "auth.mfa.enable", auth: { user: authUser }, request });
      return createSessionResponse(updated, { mfaEnabled: true, ...(recoveryCodes ? { recoveryCodes } : {}) });
    }

    if (action === "disable" || action === "regenerate") {
      if (!user.mfaEnabled || !user.mfaSecret) return badRequest("Two-factor authentication is not enabled");
      if (typeof password !== "string" || !(await comparePassword(password, user.passwordHash))) {
        return badRequest("Password is incorrect");
      }
      const codeStr = typeof code === "string" ? code.trim() : "";
      const totpOk = verifyTotp(decryptData(user.mfaSecret), codeStr, user.mfaLastUsedStep) !== null;
      const recoveryOk = user.mfaRecoveryCodes.includes(hashRecoveryCode(codeStr));
      if (!totpOk && !recoveryOk) return badRequest("Invalid authentication code");

      if (action === "disable") {
        const updated = await prisma.user.update({
          where: { id: user.id },
          data: {
            mfaEnabled: false,
            mfaSecret: null,
            // Keep recovery codes while SMS still protects the account
            ...(user.smsMfaEnabled ? {} : { mfaRecoveryCodes: [] }),
            mfaLastUsedStep: null,
            sessionVersion: { increment: 1 },
          },
        });
        await recordAudit({ action: "auth.mfa.disable", auth: { user: authUser }, request });
        return createSessionResponse(updated, { mfaEnabled: false });
      }

      const recoveryCodes = generateRecoveryCodes();
      await prisma.user.update({
        where: { id: user.id },
        data: { mfaRecoveryCodes: recoveryCodes.map(hashRecoveryCode) },
      });
      await recordAudit({ action: "auth.mfa.recovery_codes_regenerated", auth: { user: authUser }, request });
      return NextResponse.json({ success: true, recoveryCodes });
    }

    return badRequest("Unknown action. Use setup, enable, disable, or regenerate.");
  } catch (err) {
    console.error("[MFA Error]", err);
    return NextResponse.json(
      { error: "Internal Server Error", message: "Failed to update two-factor settings" },
      { status: 500 }
    );
  }
}
