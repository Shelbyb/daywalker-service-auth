import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { verifyMfaChallenge } from "@/lib/auth";
import { checkRateLimit } from "@/lib/rate-limit";
import { issueEmailMfaCode } from "@/lib/email-mfa";

/**
 * POST { mfaToken } — emails a one-time sign-in code to the account. Only for accounts with email
 * sign-in turned on. Rate-limited to 3 sends per 10 minutes per account.
 */
export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  const { mfaToken } = body as { mfaToken?: unknown };
  if (typeof mfaToken !== "string") {
    return NextResponse.json({ error: "Bad Request", message: "mfaToken is required" }, { status: 400 });
  }

  const userId = await verifyMfaChallenge(mfaToken);
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized", message: "Sign-in challenge expired. Please sign in again." }, { status: 401 });
  }

  const limit = await checkRateLimit(`mfa-email-send:${userId}`, 3, 10 * 60);
  if (!limit.allowed) {
    return NextResponse.json(
      { error: "Too Many Requests", message: "Too many codes requested. Please wait before trying again." },
      { status: 429, headers: { "Retry-After": String(limit.retryAfter ?? 600) } }
    );
  }

  const user = await prisma.user.findFirst({ where: { id: userId, deletedAt: null } });
  if (!user || !user.emailMfaEnabled) {
    return NextResponse.json({ error: "Bad Request", message: "Email sign-in is not enabled for this account" }, { status: 400 });
  }

  await issueEmailMfaCode({ id: user.id, email: user.email });
  return NextResponse.json({ success: true, message: "We sent a sign-in code to your email." });
}
