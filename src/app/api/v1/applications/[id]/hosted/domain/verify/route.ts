import { NextResponse } from "next/server";
import { getAuthUser } from "@/lib/auth";
import prisma from "@/lib/prisma";
import { domainVerificationRecordMatches, verificationRecordName } from "@/lib/hosted-domains";

type Params = { params: Promise<{ id: string }> };

/**
 * POST /api/v1/applications/:id/hosted/domain/verify — checks the TXT record. On success the domain
 * moves from PENDING to VERIFIED; it becomes ACTIVE only after its certificate and routing are in place.
 */
export async function POST(request: Request, { params }: Params) {
  const user = await getAuthUser(request);
  if (!user) return NextResponse.json({ error: "Unauthorized", message: "Authentication required" }, { status: 401 });

  const { id } = await params;
  const app = await prisma.application.findUnique({
    where: { id },
    select: { id: true, ownerId: true, customDomain: true, customDomainStatus: true, customDomainToken: true },
  });
  if (!app) return NextResponse.json({ error: "Not Found", message: "Application not found" }, { status: 404 });
  if (user.role !== "ADMIN" && app.ownerId !== user.id) {
    return NextResponse.json({ error: "Forbidden", message: "Only the owner can verify the custom domain" }, { status: 403 });
  }
  if (!app.customDomain || !app.customDomainToken) {
    return NextResponse.json({ error: "Bad Request", message: "No custom domain is set" }, { status: 400 });
  }
  if (app.customDomainStatus === "ACTIVE") {
    return NextResponse.json({ customDomainStatus: "ACTIVE" });
  }

  const matched = await domainVerificationRecordMatches(app.customDomain, app.customDomainToken);
  if (!matched) {
    return NextResponse.json(
      {
        error: "Unprocessable Entity",
        message: `The TXT record ${verificationRecordName(app.customDomain)} doesn't have the expected value yet. DNS changes can take a while.`,
        customDomainStatus: app.customDomainStatus,
      },
      { status: 422 }
    );
  }

  const updated = await prisma.application.update({
    where: { id: app.id },
    data: { customDomainStatus: "VERIFIED" },
    select: { customDomainStatus: true },
  });
  return NextResponse.json({ customDomainStatus: updated.customDomainStatus });
}
