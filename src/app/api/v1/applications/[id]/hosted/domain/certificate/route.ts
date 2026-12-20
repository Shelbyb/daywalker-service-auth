import { NextResponse } from "next/server";
import { getAuthUser } from "@/lib/auth";
import prisma from "@/lib/prisma";
import { getCertificateState, requestCustomDomainCertificate } from "@/lib/hosted-certificates";

type Params = { params: Promise<{ id: string }> };

/** Shared checks: signed in, owner or administrator, and a plan (or administrator) that allows custom domains. */
async function loadForOwner(request: Request, params: Params["params"]) {
  const user = await getAuthUser(request);
  if (!user) return { response: NextResponse.json({ error: "Unauthorized", message: "Authentication required" }, { status: 401 }) } as const;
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
  if (!app) return { response: NextResponse.json({ error: "Not Found", message: "Application not found" }, { status: 404 }) } as const;
  if (user.role !== "ADMIN" && app.ownerId !== user.id) {
    return { response: NextResponse.json({ error: "Forbidden", message: "Only the owner can manage the certificate" }, { status: 403 }) } as const;
  }
  if (user.role !== "ADMIN" && !app.owner.tier?.customDomains) {
    return { response: NextResponse.json({ error: "Payment Required", message: "Custom domains are included in a premium plan" }, { status: 402 }) } as const;
  }
  return { app, response: null } as const;
}

function present(arn: string, state: Awaited<ReturnType<typeof getCertificateState>>) {
  return {
    certificateArn: arn,
    certificateStatus: state.status,
    // The owner publishes this CNAME at their DNS provider; ACM issues the certificate once it's seen
    validation: state.validation ? { recordType: "CNAME", name: state.validation.name, value: state.validation.value } : null,
  };
}

/**
 * POST /api/v1/applications/:id/hosted/domain/certificate — requests the certificate for a verified
 * custom domain (once) and returns the DNS validation record. Calling it again returns the same state.
 */
export async function POST(request: Request, { params }: Params) {
  const access = await loadForOwner(request, params);
  if (access.response) return access.response;
  const { app } = access;

  if (!app.customDomain || (app.customDomainStatus !== "VERIFIED" && app.customDomainStatus !== "ACTIVE")) {
    return NextResponse.json({ error: "Bad Request", message: "Verify the custom domain before requesting its certificate" }, { status: 400 });
  }

  let arn = app.customDomainCertificateArn;
  if (!arn) {
    arn = await requestCustomDomainCertificate(app.customDomain);
    await prisma.application.update({ where: { id: app.id }, data: { customDomainCertificateArn: arn } });
  }
  const state = await getCertificateState(arn);
  return NextResponse.json(present(arn, state));
}

/** GET — the certificate's current status and validation record, without requesting anything. */
export async function GET(request: Request, { params }: Params) {
  const access = await loadForOwner(request, params);
  if (access.response) return access.response;
  const { app } = access;
  if (!app.customDomainCertificateArn) {
    return NextResponse.json({ error: "Not Found", message: "No certificate has been requested" }, { status: 404 });
  }
  const state = await getCertificateState(app.customDomainCertificateArn);
  return NextResponse.json(present(app.customDomainCertificateArn, state));
}
