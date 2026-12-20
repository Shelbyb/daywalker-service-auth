import { NextResponse } from "next/server";
import { Role } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { dataStore } from "@/lib/data-store";
import { hashPassword, validatePasswordStrength, extractCallerMetadata } from "@/lib/auth";
import { checkRateLimit } from "@/lib/rate-limit";
import { recordAudit } from "@/lib/audit";
import { sendVerificationEmail, sendCompleteSignupEmail } from "@/lib/account-tokens";
import { isSignupEnabled, resolveSignupService, EMAIL_PATTERN, NAME_MAX_LENGTH } from "@/lib/signup";
import { resolveApplicationSignup, subscribeNewUser } from "@/lib/app-signup";
import { checkDiscountCode, redeemDiscountCode } from "@/lib/discount-codes";

// Identical for new, existing, and throttled emails so signup can't be used to discover accounts
const GENERIC_RESPONSE = {
  success: true,
  message: "Check your inbox. If the address can be registered, we've sent a link to verify it.",
};

/**
 * GET — whether public signup is enabled (the login page uses this to show the link).
 * With `?service=<slug>`, also checks that a new account could be granted that service:
 * `service` is `{ name, slug, description }` when it can, otherwise `serviceError` explains why.
 */
export async function GET(request: Request) {
  const enabled = await isSignupEnabled();
  const slug = new URL(request.url).searchParams.get("service");
  if (!enabled || slug === null) {
    return NextResponse.json({ success: true, enabled });
  }

  const result = await resolveSignupService(slug);
  return NextResponse.json(
    result.ok
      ? {
          success: true,
          enabled,
          service: { name: result.service.name, slug: result.service.slug, description: result.service.description },
        }
      : { success: true, enabled, service: null, serviceError: result.message }
  );
}

/**
 * POST { name, email, password, serviceSlug? } — create a USER account on the default tier
 * and email a verification link. The account can't sign in until the email is verified.
 * With `serviceSlug` (from a service-specific signup link), the new account is also
 * entitled to that service, provided a new account is allowed to have it.
 */
export async function POST(request: Request) {
  if (!(await isSignupEnabled())) {
    return NextResponse.json(
      { error: "Forbidden", message: "Account signup is currently disabled" },
      { status: 403 }
    );
  }

  const body = await request.json().catch(() => ({}));
  const { name, email, password, serviceSlug, applicationUuid, discountCode } = body as {
    discountCode?: unknown;
    name?: unknown;
    email?: unknown;
    password?: unknown;
    serviceSlug?: unknown;
    applicationUuid?: unknown;
  };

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

  // Checked before any account lookup, so the answer doesn't depend on whether the email exists
  const requestedService =
    serviceSlug === undefined || serviceSlug === null || serviceSlug === ""
      ? null
      : await resolveSignupService(serviceSlug);
  if (requestedService && !requestedService.ok) {
    return NextResponse.json({ error: "Bad Request", message: requestedService.message }, { status: 400 });
  }
  // Application links subscribe the new account to the application's default plan.
  const requestedApp =
    applicationUuid === undefined || applicationUuid === null || applicationUuid === ""
      ? null
      : await resolveApplicationSignup(applicationUuid);
  if (requestedApp && !requestedApp.ok) {
    return NextResponse.json({ error: "Bad Request", message: requestedApp.message }, { status: 400 });
  }

  // A code is optional. When given, it must be usable now and for this signup's application.
  const hasDiscountCode = discountCode !== undefined && discountCode !== null && discountCode !== "";
  const requestedDiscount = hasDiscountCode ? await checkDiscountCode(discountCode, requestedApp?.ok ? requestedApp.application.id : null) : null;
  if (requestedDiscount && !requestedDiscount.ok) {
    return NextResponse.json({ error: "Bad Request", message: requestedDiscount.message }, { status: 400 });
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
      // nothing. The response is the same either way. A requested service is NOT granted here:
      // this request doesn't prove it came from the account's owner.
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

    const tierId = requestedService?.ok ? requestedService.tierId : (await dataStore.getDefaultTier())?.id ?? null;
    // The user and any application subscription are created in one transaction: both or neither
    const user = await dataStore.createUser({
      email: cleanEmail,
      name: cleanName,
      passwordHash,
      role: Role.USER,
      tierId,
      inTransaction: async (tx, created) => {
        if (requestedApp?.ok) await subscribeNewUser(created.id, requestedApp, tx);
        if (requestedDiscount?.ok) await redeemDiscountCode(tx, requestedDiscount.code.id, created.id);
      },
    });

    await recordAudit({
      action: "auth.signup",
      actor: { id: user.id, email: user.email, type: "ANONYMOUS" },
      targetType: "user",
      targetId: user.id,
      metadata: {
        tierId: user.tierId,
        serviceSlug: requestedService?.ok ? requestedService.service.slug : null,
        discountCode: requestedDiscount?.ok ? requestedDiscount.code.code : null,
      },
      request,
    });

    if (requestedApp?.ok) {
      await recordAudit({
        action: "app.subscription.signup",
        actor: { id: user.id, email: user.email, type: "SYSTEM" },
        targetType: "user",
        targetId: user.id,
        metadata: { applicationId: requestedApp.application.id, planId: requestedApp.plan.id },
        request,
      });
    }

    if (requestedService?.ok) {
      const { service } = requestedService;
      try {
        // grantEntitlement re-checks the service is still active, in case it changed since the lookup
        await dataStore.grantEntitlement(user.id, service.id);
        await recordAudit({
          action: "entitlement.grant",
          actor: { id: user.id, email: user.email, type: "SYSTEM" },
          targetType: "user",
          targetId: user.id,
          metadata: { serviceId: service.id, serviceName: service.name, serviceSlug: service.slug, via: "signup" },
          request,
        });
      } catch (err) {
        // The account still exists; an admin can grant the service later
        console.error("[Signup Entitlement Error]", (err as Error).message);
      }
    }

    await sendVerificationEmail(user);
  } catch (err) {
    // Log server-side only (includes unique-constraint races and email failures)
    console.error("[Signup Error]", (err as Error).message);
  }

  return NextResponse.json(GENERIC_RESPONSE);
}
