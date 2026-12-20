import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import prisma from "@/lib/prisma";

type Params = { params: Promise<{ id: string }> };

/**
 * PUT /api/v1/applications/:id/service — links a service to this application so its tokens are
 * quota-enforced by the application's plans. Body: { serviceId: string | null }. Null unlinks every service from this application.
 *
 * Administrators only: services have no owner in this codebase, so only an administrator can decide
 * which application a service belongs to.
 */
export async function PUT(request: Request, { params }: Params) {
  const auth = await requireAuth(request, "applications:write");
  if (auth.response) return auth.response;
  if (auth.user.role !== "ADMIN") {
    return NextResponse.json({ error: "Forbidden", message: "Administrator access required" }, { status: 403 });
  }

  const { id } = await params;
  const application = await prisma.application.findUnique({ where: { id }, select: { id: true } });
  if (!application) return NextResponse.json({ error: "Not Found", message: "Application not found" }, { status: 404 });

  let body: { serviceId?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Bad Request", message: "Request body must be JSON" }, { status: 400 });
  }
  if (body.serviceId !== null && typeof body.serviceId !== "string") {
    return NextResponse.json({ error: "Bad Request", message: "serviceId must be a service ID or null" }, { status: 400 });
  }

  if (body.serviceId === null) {
    await prisma.service.updateMany({ where: { applicationId: application.id }, data: { applicationId: null } });
    return NextResponse.json({ success: true, serviceId: null });
  }

  const service = await prisma.service.findFirst({ where: { id: body.serviceId as string, deletedAt: null }, select: { id: true, applicationId: true } });
  if (!service) return NextResponse.json({ error: "Not Found", message: "Service not found" }, { status: 404 });
  if (service.applicationId && service.applicationId !== application.id) {
    return NextResponse.json({ error: "Conflict", message: "Service is already linked to another application" }, { status: 409 });
  }

  await prisma.service.update({ where: { id: service.id }, data: { applicationId: application.id } });
  return NextResponse.json({ success: true, serviceId: service.id });
}
