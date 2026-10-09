import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { extractCallerMetadata } from "@/lib/auth";
import { checkRateLimit } from "@/lib/rate-limit";
import { recordAudit } from "@/lib/audit";
import { sendVerificationEmail } from "@/lib/account-tokens";
import { EMAIL_PATTERN } from "@/lib/signup";

const GENERIC_RESPONSE = {
  success: true,
  message: "If that account is waiting for verification, a new link has been sent.",
};

/**
 * POST { email } — re-send the verification link. Always responds the same way
 * so it can't be used to discover accounts or their verification state.
 */
export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  const raw = (body as { email?: unknown }).email;
  const email = typeof raw === "string" ? raw.toLowerCase().trim() : "";

  if (!email || !EMAIL_PATTERN.test(email)) {
    return NextResponse.json({ error: "Bad Request", message: "A valid email is required" }, { status: 400 });
  }

  const { ipAddress } = extractCallerMetadata(request);
  const [ipLimit, emailLimit] = await Promise.all([
    checkRateLimit(`verify-resend:ip:${ipAddress}`, 10, 60 * 60),
    checkRateLimit(`verify-resend:email:${email}`, 3, 60 * 60),
  ]);
  if (!ipLimit.allowed || !emailLimit.allowed) {
    return NextResponse.json(GENERIC_RESPONSE);
  }

  try {
    const user = await prisma.user.findFirst({
      where: { email, deletedAt: null, emailVerifiedAt: null },
      select: { id: true, email: true },
    });
    if (user) {
      await sendVerificationEmail(user);
      await recordAudit({
        action: "auth.email.verification_resent",
        actor: { id: user.id, email: user.email, type: "ANONYMOUS" },
        request,
      });
    }
  } catch (err) {
    console.error("[Resend Verification Error]", (err as Error).message);
  }

  return NextResponse.json(GENERIC_RESPONSE);
}
