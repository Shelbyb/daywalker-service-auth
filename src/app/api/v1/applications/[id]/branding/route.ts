import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import prisma from "@/lib/prisma";
import { getManagedApplication } from "@/lib/applications";
import { normalizeBranding } from "@/lib/storefront";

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

  const branding = await prisma.appBranding.upsert({
    where: { applicationId: application.id },
    update: result.value,
    create: { applicationId: application.id, ...result.value },
  });
  return NextResponse.json({ success: true, branding });
}
