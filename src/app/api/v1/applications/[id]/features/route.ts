import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import prisma from "@/lib/prisma";
import { getManagedApplication } from "@/lib/applications";
import { validateFeatures } from "@/lib/features";

type Params = { params: Promise<{ id: string }> };

/** GET — the application's features, in display order. */
export async function GET(request: Request, { params }: Params) {
  const auth = await requireAuth(request, "applications:read");
  if (auth.response) return auth.response;

  const { id } = await params;
  const application = await getManagedApplication(auth.user, id);
  if (!application) return NextResponse.json({ error: "Not Found", message: "Application not found" }, { status: 404 });

  const features = await prisma.applicationFeature.findMany({
    where: { applicationId: application.id },
    orderBy: { sortOrder: "asc" },
    select: { displayName: true, description: true, key: true, sortOrder: true },
  });
  return NextResponse.json({ features });
}

/** PUT — replaces the whole feature list. The list is saved in one transaction, so it's never half-applied. */
export async function PUT(request: Request, { params }: Params) {
  const auth = await requireAuth(request, "applications:write");
  if (auth.response) return auth.response;

  const { id } = await params;
  const application = await getManagedApplication(auth.user, id);
  if (!application) return NextResponse.json({ error: "Not Found", message: "Application not found" }, { status: 404 });

  const body = (await request.json().catch(() => null)) as { features?: unknown } | null;
  const result = validateFeatures(body?.features);
  if (!result.ok) return NextResponse.json({ error: "Bad Request", message: result.message }, { status: 400 });

  await prisma.$transaction([
    prisma.applicationFeature.deleteMany({ where: { applicationId: application.id } }),
    prisma.applicationFeature.createMany({
      data: result.features.map((f) => ({ ...f, applicationId: application.id })),
    }),
  ]);
  return NextResponse.json({ success: true, features: result.features });
}
