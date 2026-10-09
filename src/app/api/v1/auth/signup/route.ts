import { NextResponse } from "next/server";
import { Role } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { dataStore } from "@/lib/data-store";
import { hashPassword, validatePasswordStrength, extractCallerMetadata } from "@/lib/auth";
import { checkRateLimit } from "@/lib/rate-limit";
import { recordAudit } from "@/lib/audit";
import { sendVerificationEmail, sendCompleteSignupEmail } from "@/lib/account-tokens";
import { isSignupEnabled, EMAIL_PATTERN, NAME_MAX_LENGTH } from "@/lib/signup";

// Identical for new, existing, and throttled emails so signup can't be used to discover accounts
const GENERIC_RESPONSE = {
  success: true,
  message: "Check your inbox. If the address can be registered, we've sent a link to verify it.",
};

/**
 * GET — whether public signup is enabled (the login page uses this to show the link).
 */
export async function GET() {
  return NextResponse.json({ success: true, enabled: await isSignupEnabled() });
}

/**
 * POST { name, email, password } — create a USER account on the default tier and
 * email a verification link. The account can't sign in until the email is verified.
 */
export async function POST(request: Request) {
  if (!(await isSignupEnabled())) {
    return NextResponse.json(
      { error: "Forbidden", message: "Account signup is currently disabled" },
      { status: 403 }
    );
  }

  const body = await request.json().catch(() => ({}));
  const { name, email, password } = body as { name?: unknown; email?: unknown; password?: unknown };

  const cleanName = typeof name === "string" ? name.trim() : "";
  const cleanEmail = typeof email === "string" ? email.toLowerCase().trim() : "";

  if (!cleanName || cleanName.length > NAME_MAX_LENGTH) {
    return NextResponse.json(
      { error: "Bad Request", message: `Name is required (max ${NAME_MAX_LENGTH} characters)` },
      { status: 400 }
    );
  }
  if (!cleanEmail || !EMAIL_PATTERN.test(cleanEmail) || cleanEmail.length > 254) {
    return NextResponse.json({ error: "Bad Request", message: "A valid email is required" }, { status: 400 });
  }
  const strengthError = validatePasswordStrength(password);
  if (strengthError) {
    return NextResponse.json({ error: "Bad Request", message: strengthError }, { status: 400 });
  }

  const { ipAddress } = extractCallerMetadata(request);
  const [ipLimit, emailLimit] = await Promise.all([
    checkRateLimit(`signup:ip:${ipAddress}`, 5, 60 * 60),
    checkRateLimit(`signup:email:${cleanEmail}`, 3, 60 * 60),
  ]);
  if (!ipLimit.allowed) {
    return NextResponse.json(
      { error: "Too Many Requests", message: "Too many signup attempts. Please try again later." },
      { status: 429, headers: { "Retry-After": String(ipLimit.retryAfter ?? 3600) } }
    );
  }
  if (!emailLimit.allowed) {
    // Don't reveal per-email throttling
    return NextResponse.json(GENERIC_RESPONSE);
  }

  // Hash before the lookup so response timing is the same whether or not the email exists
  const passwordHash = await hashPassword(password as string);

  try {
    const existing = await prisma.user.findFirst({
      where: { email: cleanEmail, deletedAt: null },
      select: { id: true, email: true, emailVerifiedAt: true },
    });

    if (existing) {
      // Unverified accounts get a choose-your-password link (never a plain verification link,
      // which would activate whatever password the earlier signup set). Verified accounts get
      // nothing. The response is the same either way.
      if (!existing.emailVerifiedAt) {
        await sendCompleteSignupEmail(existing);
      }
      await recordAudit({
        action: "auth.signup.existing_email",
        actor: { id: existing.id, email: existing.email, type: "ANONYMOUS" },
        metadata: { resent: !existing.emailVerifiedAt },
        request,
      });
      return NextResponse.json(GENERIC_RESPONSE);
    }

    const defaultTier = await dataStore.getDefaultTier();
    const user = await dataStore.createUser({
      email: cleanEmail,
      name: cleanName,
      passwordHash,
      role: Role.USER,
      tierId: defaultTier?.id ?? null,
    });

    await recordAudit({
      action: "auth.signup",
      actor: { id: user.id, email: user.email, type: "ANONYMOUS" },
      targetType: "user",
      targetId: user.id,
      metadata: { tierId: user.tierId },
      request,
    });

    await sendVerificationEmail(user);
  } catch (err) {
    // Log server-side only (includes unique-constraint races and email failures)
    console.error("[Signup Error]", (err as Error).message);
  }

  return NextResponse.json(GENERIC_RESPONSE);
}
