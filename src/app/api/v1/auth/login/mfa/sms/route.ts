import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { verifyMfaChallenge } from "@/lib/auth";
import { checkRateLimit } from "@/lib/rate-limit";
import { maskPhone, startSmsVerification, describeSmsError } from "@/lib/twilio";

/**
 * During the MFA login step: text a code to the account's enrolled number.
 * Body: { mfaToken } from POST /api/v1/auth/login. The code is then submitted to
 * POST /api/v1/auth/login/mfa with method "sms".
 */
export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));
    const { mfaToken } = body as { mfaToken?: unknown };
    if (typeof mfaToken !== "string") {
      return NextResponse.json({ error: "Bad Request", message: "mfaToken is required" }, { status: 400 });
    }

    const userId = await verifyMfaChallenge(mfaToken);
    if (!userId) {
      return NextResponse.json(
        { error: "Unauthorized", message: "Sign-in challenge expired. Please sign in again." },
        { status: 401 }
      );
    }

    // Each send costs money and texts a real phone: keep it tight
    const limit = await checkRateLimit(`mfa-sms-send:${userId}`, 3, 10 * 60);
    if (!limit.allowed) {
      return NextResponse.json(
        { error: "Too Many Requests", message: "Too many codes requested. Please wait a few minutes." },
        { status: 429, headers: { "Retry-After": String(limit.retryAfter ?? 600) } }
      );
    }

    const user = await prisma.user.findFirst({
      where: { id: userId, deletedAt: null },
      select: { smsMfaEnabled: true, phoneNumber: true },
    });
    if (!user?.smsMfaEnabled || !user.phoneNumber) {
      return NextResponse.json(
        { error: "Bad Request", message: "SMS two-factor is not enabled for this account" },
        { status: 400 }
      );
    }

    try {
      await startSmsVerification(user.phoneNumber);
    } catch (err) {
      const { status, message } = describeSmsError(err);
      return NextResponse.json({ error: "SMS Error", message }, { status });
    }

    return NextResponse.json({ success: true, maskedPhone: maskPhone(user.phoneNumber) });
  } catch (err) {
    console.error("[Auth MFA SMS Send Error]", err);
    return NextResponse.json(
      { error: "Internal Server Error", message: "Failed to send code" },
      { status: 500 }
    );
  }
}
