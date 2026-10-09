import { NextResponse } from "next/server";
import { extractCallerMetadata } from "@/lib/auth";
import { checkRateLimit } from "@/lib/rate-limit";
import { recordAudit } from "@/lib/audit";
import { findValidAccountToken, consumeAccountToken } from "@/lib/account-tokens";

const INVALID_LINK = "This verification link is invalid or has expired. Request a new one.";

/**
 * POST { token } — confirm an email address from the emailed verification link.
 */
export async function POST(request: Request) {
  const { ipAddress } = extractCallerMetadata(request);
  const limit = await checkRateLimit(`verify-email:${ipAddress}`, 20, 15 * 60);
  if (!limit.allowed) {
    return NextResponse.json(
      { error: "Too Many Requests", message: "Too many attempts. Please try again later." },
      { status: 429, headers: { "Retry-After": String(limit.retryAfter ?? 900) } }
    );
  }

  const body = await request.json().catch(() => ({}));
  const token = (body as { token?: unknown }).token;

  const record = typeof token === "string" ? await findValidAccountToken(token) : null;
  if (!record || record.type !== "EMAIL_VERIFICATION" || !(await consumeAccountToken(record.id))) {
    return NextResponse.json({ error: "Bad Request", message: INVALID_LINK }, { status: 400 });
  }

  // consumeAccountToken sets emailVerifiedAt
  await recordAudit({
    action: "auth.email.verified",
    actor: { id: record.user.id, email: record.user.email, type: "USER" },
    targetType: "user",
    targetId: record.user.id,
    request,
  });

  return NextResponse.json({
    success: true,
    email: record.user.email,
    message: "Email verified. You can now sign in.",
  });
}
