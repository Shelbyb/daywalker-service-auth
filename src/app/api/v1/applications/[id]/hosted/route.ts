import { NextResponse } from "next/server";
import { getAuthUser } from "@/lib/auth";
import prisma from "@/lib/prisma";
import { generateSlug, hostedUrl, HOSTED_BASE_DOMAIN } from "@/lib/hosted-domains";

type Params = { params: Promise<{ id: string }> };

/**
 * GET /api/v1/applications/:id/hosted — the address of this application's hosted pages. Creates the
 * generated <label>.daywalker.host address the first time it's asked for. The owner or an administrator may read it.
 */
export async function GET(request: Request, { params }: Params) {
  const user = await getAuthUser(request);
  if (!user) return NextResponse.json({ error: "Unauthorized", message: "Authentication required" }, { status: 401 });

  const { id } = await params;
  const app = await prisma.application.findUnique({
    where: { id },
    select: { id: true, ownerId: true, name: true, hostedSlug: true, customDomain: true, customDomainStatus: true },
  });
  if (!app) return NextResponse.json({ error: "Not Found", message: "Application not found" }, { status: 404 });
  if (user.role !== "ADMIN" && app.ownerId !== user.id) {
    return NextResponse.json({ error: "Forbidden", message: "Only the owner can view hosted pages" }, { status: 403 });
  }

  let slug = app.hostedSlug;
  // A unique-label collision is very unlikely with the random suffix; retry a few times rather than fail
  for (let attempt = 0; !slug && attempt < 5; attempt++) {
    const candidate = generateSlug(app.name);
    const taken = await prisma.application.findUnique({ where: { hostedSlug: candidate }, select: { id: true } });
    if (taken) continue;
    try {
      const saved = await prisma.application.update({ where: { id }, data: { hostedSlug: candidate }, select: { hostedSlug: true } });
      slug = saved.hostedSlug;
    } catch {
      // Lost a race for the same label: try again with a new suffix
    }
  }
  if (!slug) {
    return NextResponse.json({ error: "Internal Server Error", message: "Could not assign a hosted address" }, { status: 500 });
  }

  return NextResponse.json({
    baseDomain: HOSTED_BASE_DOMAIN,
    url: hostedUrl(slug),
    customDomain: app.customDomain,
    customDomainStatus: app.customDomainStatus,
  });
}
