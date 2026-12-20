import { NextResponse } from "next/server";
import { getAuthUser } from "@/lib/auth";
import prisma from "@/lib/prisma";
import { recordAudit } from "@/lib/audit";
import { attachCertificate, hostedLoadBalancerName, ListenerFullError } from "@/lib/hosted-alb";
import { getCertificateState } from "@/lib/hosted-certificates";

type Params = { params: Promise<{ id: string }> };

/**
 * POST /api/v1/applications/:id/hosted/domain/activate — once the domain is verified and its certificate
 * is issued, adds the certificate to the hosted load balancer and marks the domain ACTIVE. Idempotent.
 * The owner must point their domain's CNAME at the load balancer; the response says where.
 */
export async function POST(request: Request, { params }: Params) {
  const user = await getAuthUser(request);
  if (!user) return NextResponse.json({ error: "Unauthorized", message: "Authentication required" }, { status: 401 });

  const { id } = await params;
  const app = await prisma.application.findUnique({
    where: { id },
    select: {
      id: true,
      ownerId: true,
      customDomain: true,
      customDomainStatus: true,
      customDomainCertificateArn: true,
      owner: { select: { tier: { select: { customDomains: true } } } },
    },
  });
  if (!app) return NextResponse.json({ error: "Not Found", message: "Application not found" }, { status: 404 });
  if (user.role !== "ADMIN" && app.ownerId !== user.id) {
    return NextResponse.json({ error: "Forbidden", message: "Only the owner can activate the domain" }, { status: 403 });
  }
  if (user.role !== "ADMIN" && !app.owner.tier?.customDomains) {
    return NextResponse.json({ error: "Payment Required", message: "Custom domains are included in a premium plan" }, { status: 402 });
  }
  if (!app.customDomain || !app.customDomainCertificateArn || (app.customDomainStatus !== "VERIFIED" && app.customDomainStatus !== "ACTIVE")) {
    return NextResponse.json({ error: "Bad Request", message: "Verify the domain and request its certificate first" }, { status: 400 });
  }

  const state = await getCertificateState(app.customDomainCertificateArn);
  if (state.status !== "ISSUED") {
    return NextResponse.json(
      { error: "Conflict", message: `The certificate isn't issued yet (status ${state.status}). Publish its DNS record and try again.` },
      { status: 409 }
    );
  }

  try {
    await attachCertificate(app.customDomainCertificateArn);
  } catch (err) {
    if (err instanceof ListenerFullError) {
      return NextResponse.json({ error: "Service Unavailable", message: "No room for more custom domains right now. Please contact support." }, { status: 503 });
    }
    throw err;
  }

  const updated = await prisma.application.update({
    where: { id: app.id },
    data: { customDomainStatus: "ACTIVE" },
    select: { customDomainStatus: true },
  });
  await recordAudit({
    action: "application.hosted_domain.activated",
    actor: { id: user.id, email: user.email, type: "USER" },
    metadata: { applicationId: app.id, domain: app.customDomain },
    request,
  });
  return NextResponse.json({
    customDomainStatus: updated.customDomainStatus,
    dns: { recordType: "CNAME", name: app.customDomain, value: hostedLoadBalancerName() },
  });
}
