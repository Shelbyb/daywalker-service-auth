import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getAuthUser, comparePassword, createSessionResponse } from "@/lib/auth";
import { checkRateLimit } from "@/lib/rate-limit";
import { recordAudit } from "@/lib/audit";
import { generateRecoveryCodes, hashRecoveryCode } from "@/lib/totp";
import {
  normalizePhone,
  maskPhone,
  isSmsAvailable,
  startSmsVerification,
  checkSmsVerification,
  describeSmsError,
} from "@/lib/twilio";

function badRequest(message: string) {
  return NextResponse.json({ error: "Bad Request", message }, { status: 400 });
}

/** Sending costs money and can be abused to spam a number, so it's limited separately. */
async function sendLimited(userId: string) {
  const limit = await checkRateLimit(`mfa-sms-send:${userId}`, 3, 10 * 60);
  if (limit.allowed) return null;
  return NextResponse.json(
    { error: "Too Many Requests", message: "Too many codes requested. Please wait a few minutes." },
    { status: 429, headers: { "Retry-After": String(limit.retryAfter ?? 600) } }
  );
}

async function send(phone: string) {
  try {
    await startSmsVerification(phone);
    return null;
  } catch (err) {
    const { status, message } = describeSmsError(err);
    return NextResponse.json({ error: "SMS Error", message }, { status });
  }
}

/**
 * SMS two-factor (Twilio Verify) for the signed-in user. Works alongside TOTP;
 * recovery codes are shared between the two methods.
 *
 * Actions:
 *  - start:       { phoneNumber } text a code to a new number (not active until "enable")
 *  - enable:      { code } confirm the number; returns recovery codes if the user had none
 *  - send:        text a code to the enrolled number (to confirm disable / regenerate)
 *  - disable:     { password, code } turn SMS 2FA off (code may be a recovery code)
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
    const { action, phoneNumber, code, password } = body as {
      action?: string;
      phoneNumber?: unknown;
      code?: unknown;
      password?: unknown;
    };
    const codeStr = typeof code === "string" ? code.trim() : "";

    const user = await prisma.user.findFirst({ where: { id: authUser.id, deletedAt: null } });
    if (!user) {
      return NextResponse.json({ error: "Unauthorized", message: "Account not found" }, { status: 401 });
    }

    if (action === "start") {
      if (user.smsMfaEnabled) return badRequest("SMS two-factor is already enabled. Disable it to change your number.");
      if (!(await isSmsAvailable())) {
        return NextResponse.json(
          { error: "Service Unavailable", message: "SMS two-factor isn't available right now" },
          { status: 503 }
        );
      }
      const phone = normalizePhone(phoneNumber);
      if (!phone) return badRequest("Enter your number in international format, e.g. +1 555 010 9999");

      const limited = await sendLimited(user.id);
      if (limited) return limited;

      await prisma.user.update({
        where: { id: user.id },
        data: { phoneNumber: phone, phoneVerifiedAt: null },
      });
      const failed = await send(phone);
      if (failed) return failed;
      return NextResponse.json({ success: true, maskedPhone: maskPhone(phone) });
    }

    if (action === "enable") {
      if (user.smsMfaEnabled) return badRequest("SMS two-factor is already enabled");
      if (!user.phoneNumber) return badRequest("Start setup first");

      let approved: boolean;
      try {
        approved = await checkSmsVerification(user.phoneNumber, codeStr);
      } catch (err) {
        const { status, message } = describeSmsError(err);
        return NextResponse.json({ error: "SMS Error", message }, { status });
      }
      if (!approved) return badRequest("Invalid or expired code. Request a new one and try again.");

      // Recovery codes are shared with TOTP: only issue a set if the user doesn't have one
      const recoveryCodes = user.mfaRecoveryCodes.length === 0 ? generateRecoveryCodes() : null;
      const updated = await prisma.user.update({
        where: { id: user.id },
        data: {
          smsMfaEnabled: true,
          phoneVerifiedAt: new Date(),
          ...(recoveryCodes ? { mfaRecoveryCodes: recoveryCodes.map(hashRecoveryCode) } : {}),
          // Sign out sessions that were established without the second factor
          sessionVersion: { increment: 1 },
        },
      });
      await recordAudit({
        action: "auth.mfa.sms.enable",
        auth: { user: authUser },
        metadata: { phone: maskPhone(user.phoneNumber) },
        request,
      });
      return createSessionResponse(updated, {
        smsMfaEnabled: true,
        maskedPhone: maskPhone(user.phoneNumber),
        ...(recoveryCodes ? { recoveryCodes } : {}),
      });
    }

    if (action === "send") {
      if (!user.smsMfaEnabled || !user.phoneNumber) return badRequest("SMS two-factor is not enabled");
      const limited = await sendLimited(user.id);
      if (limited) return limited;
      const failed = await send(user.phoneNumber);
      if (failed) return failed;
      return NextResponse.json({ success: true, maskedPhone: maskPhone(user.phoneNumber) });
    }

    if (action === "disable" || action === "regenerate") {
      if (!user.smsMfaEnabled || !user.phoneNumber) return badRequest("SMS two-factor is not enabled");
      if (typeof password !== "string" || !(await comparePassword(password, user.passwordHash))) {
        return badRequest("Password is incorrect");
      }

      const recoveryOk = user.mfaRecoveryCodes.includes(hashRecoveryCode(codeStr));
      let smsOk = false;
      if (!recoveryOk) {
        try {
          smsOk = await checkSmsVerification(user.phoneNumber, codeStr);
        } catch (err) {
          const { status, message } = describeSmsError(err);
          return NextResponse.json({ error: "SMS Error", message }, { status });
        }
      }
      if (!smsOk && !recoveryOk) return badRequest("Invalid authentication code");

      if (action === "disable") {
        const updated = await prisma.user.update({
          where: { id: user.id },
          data: {
            smsMfaEnabled: false,
            phoneNumber: null,
            phoneVerifiedAt: null,
            // Keep recovery codes while TOTP still protects the account
            ...(user.mfaEnabled ? {} : { mfaRecoveryCodes: [] }),
            sessionVersion: { increment: 1 },
          },
        });
        await recordAudit({ action: "auth.mfa.sms.disable", auth: { user: authUser }, request });
        return createSessionResponse(updated, { smsMfaEnabled: false });
      }

      const recoveryCodes = generateRecoveryCodes();
      await prisma.user.update({
        where: { id: user.id },
        data: { mfaRecoveryCodes: recoveryCodes.map(hashRecoveryCode) },
      });
      await recordAudit({ action: "auth.mfa.recovery_codes_regenerated", auth: { user: authUser }, request });
      return NextResponse.json({ success: true, recoveryCodes });
    }

    return badRequest("Unknown action. Use start, enable, send, disable, or regenerate.");
  } catch (err) {
    console.error("[SMS MFA Error]", err);
    return NextResponse.json(
      { error: "Internal Server Error", message: "Failed to update SMS two-factor settings" },
      { status: 500 }
    );
  }
}
