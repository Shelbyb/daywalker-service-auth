import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { extractCallerMetadata } from "@/lib/auth";
import { checkRateLimit } from "@/lib/rate-limit";
import { recordAudit } from "@/lib/audit";
import { sendPasswordResetEmail } from "@/lib/account-tokens";

const GENERIC_RESPONSE = {
  success: true,
  message: "If an account exists for that email, a password reset link has been sent.",
};

/**
 * Request a password reset email. Always responds the same way so the endpoint
 * cannot be used to discover which emails have accounts.
 */
export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  const email = typeof (body as { email?: unknown }).email === "string"
    ? (body as { email: string }).email.toLowerCase().trim()
    : "";

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json({ error: "Bad Request", message: "A valid email is required" }, { status: 400 });
  }

  const { ipAddress } = extractCallerMetadata(request);
  const [ipLimit, emailLimit] = await Promise.all([
    checkRateLimit(`pwreset:ip:${ipAddress}`, 10, 60 * 60),
    checkRateLimit(`pwreset:email:${email}`, 3, 60 * 60),
  ]);
  if (!ipLimit.allowed || !emailLimit.allowed) {
    // Same response as success: don't reveal throttling per email
    return NextResponse.json(GENERIC_RESPONSE);
  }

  try {
    const user = await prisma.user.findFirst({
      where: { email, deletedAt: null },
      select: { id: true, email: true },
    });
    if (user) {
      await sendPasswordResetEmail(user);
      await recordAudit({
        action: "auth.password.reset_requested",
        actor: { id: user.id, email: user.email, type: "ANONYMOUS" },
        request,
      });
    }
  } catch (err) {
    // Log server-side only; the caller still gets the generic response
    console.error("[Forgot Password Error]", (err as Error).message);
  }

  return NextResponse.json(GENERIC_RESPONSE);
}
