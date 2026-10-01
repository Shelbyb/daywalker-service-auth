import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { hashPassword, validatePasswordStrength, extractCallerMetadata } from "@/lib/auth";
import { checkRateLimit } from "@/lib/rate-limit";
import { recordAudit } from "@/lib/audit";
import { findValidAccountToken, consumeAccountToken } from "@/lib/account-tokens";

const INVALID_LINK = "This link is invalid or has expired. Request a new one.";

/**
 * GET ?token=… — check a reset/invite link before showing the form.
 */
export async function GET(request: Request) {
  const token = new URL(request.url).searchParams.get("token") || "";
  const record = await findValidAccountToken(token);
  if (!record) {
    return NextResponse.json({ error: "Bad Request", message: INVALID_LINK }, { status: 400 });
  }
  return NextResponse.json({ success: true, email: record.user.email, type: record.type });
}

/**
 * POST { token, newPassword } — set a new password from an emailed link
 * (password reset or account invite). Signs out all existing sessions.
 */
export async function POST(request: Request) {
  const { ipAddress } = extractCallerMetadata(request);
  const limit = await checkRateLimit(`pwreset-submit:${ipAddress}`, 10, 15 * 60);
  if (!limit.allowed) {
    return NextResponse.json(
      { error: "Too Many Requests", message: "Too many attempts. Please try again later." },
      { status: 429, headers: { "Retry-After": String(limit.retryAfter ?? 900) } }
    );
  }

  const body = await request.json().catch(() => ({}));
  const { token, newPassword } = body as { token?: unknown; newPassword?: unknown };

  const strengthError = validatePasswordStrength(newPassword);
  if (strengthError) {
    return NextResponse.json({ error: "Bad Request", message: strengthError }, { status: 400 });
  }

  const record = typeof token === "string" ? await findValidAccountToken(token) : null;
  if (!record || !(await consumeAccountToken(record.id))) {
    return NextResponse.json({ error: "Bad Request", message: INVALID_LINK }, { status: 400 });
  }

  await prisma.user.update({
    where: { id: record.userId },
    data: {
      passwordHash: await hashPassword(newPassword as string),
      sessionVersion: { increment: 1 },
    },
  });
  await recordAudit({
    action: record.type === "INVITE" ? "auth.invite.accepted" : "auth.password.reset",
    actor: { id: record.user.id, email: record.user.email, type: "USER" },
    request,
  });

  return NextResponse.json({
    success: true,
    message: "Password set. You can now sign in.",
  });
}
