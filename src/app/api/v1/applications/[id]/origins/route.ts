import { NextResponse } from "next/server";
import { getAuthUser } from "@/lib/auth";
import prisma from "@/lib/prisma";
import { recordAudit } from "@/lib/audit";
import { normalizeOrigin, MAX_ALLOWED_ORIGINS } from "@/lib/cors";

type Params = { params: Promise<{ id: string }> };

/**
 * PUT /api/v1/applications/:id/origins — body { origins: string[] }. Replaces the list of sites allowed
 * to call the consent endpoints from a browser. The application's owner or an administrator may change it.
 */
export async function PUT(request: Request, { params }: Params) {
  const user = await getAuthUser(request);
  if (!user) return NextResponse.json({ error: "Unauthorized", message: "Authentication required" }, { status: 401 });

  const { id } = await params;
  const app = await prisma.application.findUnique({ where: { id }, select: { id: true, ownerId: true, allowedOrigins: true } });
  if (!app) return NextResponse.json({ error: "Not Found", message: "Application not found" }, { status: 404 });
  if (user.role !== "ADMIN" && app.ownerId !== user.id) {
    return NextResponse.json({ error: "Forbidden", message: "Only the owner can change allowed sites" }, { status: 403 });
  }

  const body = (await request.json().catch(() => ({}))) as { origins?: unknown };
  if (!Array.isArray(body.origins) || body.origins.length > MAX_ALLOWED_ORIGINS || !body.origins.every((o) => typeof o === "string")) {
    return NextResponse.json({ error: "Bad Request", message: `origins must be a list of up to ${MAX_ALLOWED_ORIGINS} site addresses` }, { status: 400 });
  }
  const normalized: string[] = [];
  for (const raw of body.origins as string[]) {
    const origin = normalizeOrigin(raw);
    if (!origin) {
      return NextResponse.json(
        { error: "Bad Request", message: `'${raw}' isn't a valid site address. Use https://example.com (no path), or http://localhost for development.` },
        { status: 400 }
      );
    }
    if (!normalized.includes(origin)) normalized.push(origin);
  }

  const updated = await prisma.application.update({ where: { id }, data: { allowedOrigins: normalized }, select: { allowedOrigins: true } });
  await recordAudit({
    action: "application.origins.update",
    targetType: "Application",
    targetId: id,
    metadata: { count: normalized.length, previousCount: app.allowedOrigins.length },
    actor: { id: user.id, email: user.email, type: "USER" },
    request,
  });
  return NextResponse.json({ success: true, origins: updated.allowedOrigins });
}
