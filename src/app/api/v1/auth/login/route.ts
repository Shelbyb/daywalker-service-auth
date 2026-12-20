import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import crypto from "crypto";
import {
  comparePassword,
  hashPassword,
  createSessionResponse,
  signMfaChallenge,
  extractCallerMetadata,
} from "@/lib/auth";
import { checkRateLimit } from "@/lib/rate-limit";
import { recordAudit } from "@/lib/audit";
import { maskPhone, isSmsAvailable } from "@/lib/twilio";

// Hash compared against when the email is unknown, so response timing does not
// reveal whether an account exists.
let dummyHash: Promise<string> | null = null;
function getDummyHash(): Promise<string> {
  dummyHash ??= hashPassword(crypto.randomBytes(32).toString("hex"));
  return dummyHash;
}

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));
    const { email, password } = body as { email?: unknown; password?: unknown };

    if (typeof email !== "string" || typeof password !== "string" || !email || !password) {
      return NextResponse.json(
        { error: "Bad Request", message: "Email and password are required" },
        { status: 400 }
      );
    }

    const cleanEmail = email.toLowerCase().trim();
    const { ipAddress } = extractCallerMetadata(request);

    // Brute-force protection: per-IP and per-account sliding windows
    const [ipLimit, accountLimit] = await Promise.all([
      checkRateLimit(`login:ip:${ipAddress}`, 20, 15 * 60),
      checkRateLimit(`login:email:${cleanEmail}`, 10, 15 * 60),
    ]);
    if (!ipLimit.allowed || !accountLimit.allowed) {
      const retryAfter = Math.max(ipLimit.retryAfter ?? 0, accountLimit.retryAfter ?? 0);
      await recordAudit({
        action: "auth.login.rate_limited",
        actor: { email: cleanEmail, type: "ANONYMOUS" },
        request,
      });
      return NextResponse.json(
        { error: "Too Many Requests", message: "Too many login attempts. Please try again later." },
        { status: 429, headers: { "Retry-After": String(retryAfter) } }
      );
    }

    const user = await prisma.user.findFirst({
      where: { email: cleanEmail, deletedAt: null },
    });

    const isMatch = await comparePassword(password, user?.passwordHash ?? (await getDummyHash()));
    if (!user || !isMatch) {
      await recordAudit({
        action: "auth.login.failed",
        actor: { id: user?.id, email: cleanEmail, type: "ANONYMOUS" },
        request,
      });
      return NextResponse.json(
        { error: "Unauthorized", message: "Invalid email or password" },
        { status: 401 }
      );
    }

    if (!user.emailVerifiedAt) {
      // Correct password, but the inbox hasn't been confirmed: no session or MFA challenge
      await recordAudit({
        action: "auth.login.unverified",
        actor: { id: user.id, email: user.email, type: "ANONYMOUS" },
        request,
      });
      return NextResponse.json(
        {
          error: "Forbidden",
          code: "EMAIL_NOT_VERIFIED",
          message: "Please verify your email address before signing in. Check your inbox for the link.",
        },
        { status: 403 }
      );
    }

    if (user.mfaEnabled || user.smsMfaEnabled || user.emailMfaEnabled) {
      // Password verified; the session is only issued after the second factor
      const mfaMethods = [
        ...(user.mfaEnabled ? ["totp"] : []),
        ...(user.smsMfaEnabled && user.phoneNumber ? ["sms"] : []),
        ...(user.emailMfaEnabled ? ["email"] : []),
      ];
      return NextResponse.json({
        success: true,
        mfaRequired: true,
        mfaToken: await signMfaChallenge(user.id),
        mfaMethods,
        maskedPhone: mfaMethods.includes("sms") ? maskPhone(user.phoneNumber) : null,
        // When false, SMS users should fall back to a recovery code
        smsAvailable: mfaMethods.includes("sms") ? await isSmsAvailable() : false,
      });
    }

    await recordAudit({
      action: "auth.login",
      actor: { id: user.id, email: user.email, type: "USER" },
      request,
    });
    return createSessionResponse(user, {
      mfaRecommended: user.role === "ADMIN",
    });
  } catch (err) {
    console.error("[Auth Login Error]", err);
    return NextResponse.json(
      { error: "Internal Server Error", message: "Failed to authenticate" },
      { status: 500 }
    );
  }
}
