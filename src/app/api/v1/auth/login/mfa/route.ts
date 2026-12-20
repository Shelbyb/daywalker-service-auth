import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { verifyMfaChallenge, createSessionResponse } from "@/lib/auth";
import { checkRateLimit } from "@/lib/rate-limit";
import { recordAudit } from "@/lib/audit";
import { verifyEmailMfaCode } from "@/lib/email-mfa";
import { decryptData } from "@/lib/encryption";
import { verifyTotp, hashRecoveryCode } from "@/lib/totp";
import { checkSmsVerification, describeSmsError } from "@/lib/twilio";

/**
 * Second login step for MFA-enabled accounts: exchange the challenge token from
 * POST /api/v1/auth/login plus a code for a session.
 *
 * Body: { mfaToken, code, method? } where method is "totp" (authenticator app) or
 * "sms" (code texted via POST /api/v1/auth/login/mfa/sms). Defaults to TOTP when it's
 * enabled. A recovery code is accepted with either method.
 */
export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));
    const { mfaToken, code, method } = body as { mfaToken?: unknown; code?: unknown; method?: unknown };

    if (typeof mfaToken !== "string" || typeof code !== "string" || !code.trim()) {
      return NextResponse.json(
        { error: "Bad Request", message: "mfaToken and code are required" },
        { status: 400 }
      );
    }

    const userId = await verifyMfaChallenge(mfaToken);
    if (!userId) {
      return NextResponse.json(
        { error: "Unauthorized", message: "Sign-in challenge expired. Please sign in again." },
        { status: 401 }
      );
    }

    const limit = await checkRateLimit(`mfa:${userId}`, 5, 5 * 60);
    if (!limit.allowed) {
      return NextResponse.json(
        { error: "Too Many Requests", message: "Too many attempts. Please sign in again later." },
        { status: 429, headers: { "Retry-After": String(limit.retryAfter ?? 300) } }
      );
    }

    const user = await prisma.user.findFirst({ where: { id: userId, deletedAt: null } });
    if (!user || !(user.mfaEnabled || user.smsMfaEnabled || user.emailMfaEnabled)) {
      return NextResponse.json(
        { error: "Unauthorized", message: "Two-factor authentication is not enabled" },
        { status: 401 }
      );
    }

    const trimmed = code.trim();

    if (method === "email") {
      if (!user.emailMfaEnabled) {
        return NextResponse.json({ error: "Unauthorized", message: "Email sign-in is not enabled" }, { status: 401 });
      }
      const ok = await verifyEmailMfaCode(user.id, trimmed);
      if (!ok) {
        return NextResponse.json({ error: "Unauthorized", message: "That code is incorrect or has expired." }, { status: 401 });
      }
      await recordAudit({
        action: "auth.login",
        actor: { id: user.id, email: user.email, type: "USER" },
        metadata: { mfa: "email" },
        request,
      });
      return createSessionResponse(user);
    }

    const useSms = method === "sms" || (method === undefined && !user.mfaEnabled);

    if (useSms && user.smsMfaEnabled && user.phoneNumber && /^\d{4,10}$/.test(trimmed)) {
      let approved = false;
      try {
        approved = await checkSmsVerification(user.phoneNumber, trimmed);
      } catch (err) {
        // Provider outage: tell the user to fall back to a recovery code
        const { status, message } = describeSmsError(err);
        return NextResponse.json({ error: "SMS Error", message }, { status });
      }
      if (approved) {
        await recordAudit({
          action: "auth.login",
          actor: { id: user.id, email: user.email, type: "USER" },
          metadata: { mfa: "sms" },
          request,
        });
        return createSessionResponse(user);
      }
    }

    const matchedStep =
      !useSms && user.mfaEnabled && user.mfaSecret
        ? verifyTotp(decryptData(user.mfaSecret), trimmed, user.mfaLastUsedStep)
        : null;

    if (matchedStep !== null) {
      // Atomic guard against replaying the same code in a concurrent request
      const updated = await prisma.user.updateMany({
        where: {
          id: user.id,
          OR: [{ mfaLastUsedStep: null }, { mfaLastUsedStep: { lt: matchedStep } }],
        },
        data: { mfaLastUsedStep: matchedStep },
      });
      if (updated.count === 1) {
        await recordAudit({
          action: "auth.login",
          actor: { id: user.id, email: user.email, type: "USER" },
          metadata: { mfa: "totp" },
          request,
        });
        return createSessionResponse(user);
      }
    } else if (user.mfaRecoveryCodes.length > 0) {
      const codeHash = hashRecoveryCode(trimmed);
      if (user.mfaRecoveryCodes.includes(codeHash)) {
        const remaining = user.mfaRecoveryCodes.filter((c) => c !== codeHash);
        await prisma.user.update({
          where: { id: user.id },
          data: { mfaRecoveryCodes: remaining },
        });
        await recordAudit({
          action: "auth.login",
          actor: { id: user.id, email: user.email, type: "USER" },
          metadata: { mfa: "recovery_code", recoveryCodesRemaining: remaining.length },
          request,
        });
        return createSessionResponse(user, { recoveryCodesRemaining: remaining.length });
      }
    }

    await recordAudit({
      action: "auth.mfa.failed",
      actor: { id: user.id, email: user.email, type: "USER" },
      request,
    });
    return NextResponse.json(
      { error: "Unauthorized", message: "Invalid authentication code" },
      { status: 401 }
    );
  } catch (err) {
    console.error("[Auth MFA Login Error]", err);
    return NextResponse.json(
      { error: "Internal Server Error", message: "Failed to verify code" },
      { status: 500 }
    );
  }
}
