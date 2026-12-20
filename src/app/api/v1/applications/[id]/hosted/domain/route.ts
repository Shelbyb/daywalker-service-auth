import { NextResponse } from "next/server";
import { getAuthUser } from "@/lib/auth";
import prisma from "@/lib/prisma";
import { recordAudit } from "@/lib/audit";
import { newVerificationToken, validateCustomDomain, verificationRecordName } from "@/lib/hosted-domains";
import { disableDistribution } from "@/lib/hosted-cdn";

type Params = { params: Promise<{ id: string }> };

/**
 * PUT /api/v1/applications/:id/hosted/domain — body { domain }. Sets the customer's own hostname for
 * hosted pages and starts verification (status PENDING). Premium: the owner's plan must include custom
 * domains, or the caller is an administrator. Replaces any domain already set.
 */
export async function PUT(request: Request, { params }: Params) {
  const access = await loadForOwner(request, params);
  if (access.error) return access.error;
  const { app, user } = access;

  const body = (await request.json().catch(() => ({}))) as { domain?: unknown };
  const checked = validateCustomDomain(body.domain);
  if (!checked.ok) return NextResponse.json({ error: "Bad Request", message: checked.message }, { status: 400 });

  const taken = await prisma.application.findFirst({
    where: { customDomain: checked.host, NOT: { id: app.id } },
    select: { id: true },
  });
  if (taken) return NextResponse.json({ error: "Conflict", message: "That domain is already in use" }, { status: 409 });

  const token = newVerificationToken();
  const updated = await prisma.application.update({
    where: { id: app.id },
    data: { customDomain: checked.host, customDomainStatus: "PENDING", customDomainToken: token },
    select: { customDomain: true, customDomainStatus: true },
  });
  await recordAudit({
    action: "application.hosted_domain.set",
    actor: { id: user.id, email: user.email, type: "USER" },
    metadata: { applicationId: app.id, domain: checked.host },
    request,
  });
  return NextResponse.json({
    customDomain: updated.customDomain,
    customDomainStatus: updated.customDomainStatus,
    verification: { recordType: "TXT", name: verificationRecordName(checked.host), value: token },
  });
}

/** DELETE /api/v1/applications/:id/hosted/domain — removes the custom domain. */
export async function DELETE(request: Request, { params }: Params) {
  const access = await loadForOwner(request, params);
  if (access.error) return access.error;
  const { app, user } = access;

  // Disable the distribution first, so the domain stops being served and its alias is freed
  if (app.customDomainDistributionId) {
    await disableDistribution(app.customDomainDistributionId).catch((err) => console.error("[Hosted Disable Error]", err));
  }
  await prisma.application.update({
    where: { id: app.id },
    data: { customDomain: null, customDomainStatus: null, customDomainToken: null, customDomainCertificateArn: null, customDomainDistributionId: null, customDomainCloudfrontDomain: null },
  });
  await recordAudit({
    action: "application.hosted_domain.removed",
    actor: { id: user.id, email: user.email, type: "USER" },
    metadata: { applicationId: app.id },
    request,
  });
  return NextResponse.json({ success: true });
}

/** Shared checks: signed in, the application exists, the caller owns it or is an administrator, and the owner's plan allows custom domains. */
async function loadForOwner(request: Request, params: Params["params"]) {
  const user = await getAuthUser(request);
  if (!user) {
    return { error: NextResponse.json({ error: "Unauthorized", message: "Authentication required" }, { status: 401 }) } as const;
  }
  const { id } = await params;
  const app = await prisma.application.findUnique({
    where: { id },
    select: { id: true, ownerId: true, customDomain: true, customDomainCertificateArn: true, customDomainDistributionId: true, owner: { select: { tier: { select: { customDomains: true } } } } },
  });
  if (!app) return { error: NextResponse.json({ error: "Not Found", message: "Application not found" }, { status: 404 }) } as const;
  if (user.role !== "ADMIN" && app.ownerId !== user.id) {
    return { error: NextResponse.json({ error: "Forbidden", message: "Only the owner can change the custom domain" }, { status: 403 }) } as const;
  }
  if (user.role !== "ADMIN" && !app.owner.tier?.customDomains) {
    return {
      error: NextResponse.json(
        { error: "Payment Required", message: "Custom domains are included in a premium plan" },
        { status: 402 }
      ),
    } as const;
  }
  return { app, user, error: null } as const;
}
