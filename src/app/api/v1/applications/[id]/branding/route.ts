import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import prisma from "@/lib/prisma";
import { getManagedApplication } from "@/lib/applications";
import { normalizeBranding } from "@/lib/storefront";
import { isLogoUrlForApplication } from "@/lib/s3-logos";

type Params = { params: Promise<{ id: string }> };

export async function PUT(request: Request, { params }: Params) {
  const auth = await requireAuth(request, "applications:write");
  if (auth.response) return auth.response;

  const { id } = await params;
  const application = await getManagedApplication(auth.user, id);
  if (!application) return NextResponse.json({ error: "Not Found", message: "Application not found" }, { status: 404 });

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) ?? {};
  } catch {
    return NextResponse.json({ error: "Bad Request", message: "Request body must be JSON" }, { status: 400 });
  }

  const result = normalizeBranding(body);
  if (!result.ok) return NextResponse.json({ error: "Bad Request", message: result.message }, { status: 400 });

  // Logos come only from this application's own verified uploads, never an arbitrary URL
  if (result.value.logoUrl && !isLogoUrlForApplication(result.value.logoUrl, application.uuid)) {
    return NextResponse.json({ error: "Bad Request", message: "Upload a logo through the logo endpoint" }, { status: 400 });
  }

  // Only fields present in the request change, so a color edit doesn't clear the logo
  const update = Object.fromEntries(
    Object.entries(result.value).filter(([k]) => k in body)
  );
  const branding = await prisma.appBranding.upsert({
    where: { applicationId: application.id },
    update,
    create: { applicationId: application.id, ...result.value },
  });
  return NextResponse.json({ success: true, branding });
}
