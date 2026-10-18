import { NextResponse } from "next/server";
import { requireAdmin, resolveClientIp } from "@/lib/auth";
import { dataStore } from "@/lib/data-store";
import { recordAudit } from "@/lib/audit";
import { isServiceStatus, type ServiceStatus } from "@/lib/service-status";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const adminAuth = await requireAdmin(request, "services:update");
  if (adminAuth.response) {
    return adminAuth.response;
  }

  const ip = resolveClientIp(request);
  const params = await context.params;
  const idOrSlug = params.id;

  const service =
    (await dataStore.getServiceById(idOrSlug)) ?? (await dataStore.getServiceBySlug(idOrSlug));
  if (!service) {
    return NextResponse.json(
      { error: "NOT_FOUND", message: `Service '${idOrSlug}' not found` },
      { status: 404 }
    );
  }

  let body: { status?: ServiceStatus; reason?: string } = {};
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "INVALID_REQUEST", message: "Request body must be valid JSON" },
      { status: 400 }
    );
  }

  const { status, reason } = body;
  if (!status || !isServiceStatus(status)) {
    return NextResponse.json(
      { error: "INVALID_REQUEST", message: `Invalid status: '${status}'` },
      { status: 400 }
    );
  }

  try {
    const updated = await dataStore.updateServiceStatus(service.id, status, reason);
    await recordAudit({
      action: "admin.service_status_updated",
      targetType: "SERVICE",
      targetId: service.id,
      request,
      metadata: {
        serviceSlug: service.slug,
        status,
        reason: reason ?? null,
        ip,
      },
    });

    return NextResponse.json({
      ok: true,
      serviceSlug: service.slug,
      status: updated?.status ?? status,
      updatedAt: new Date().toISOString(),
    });
  } catch (err: any) {
    console.error("[Update Service Status Error]", err);
    return NextResponse.json(
      { error: "INTERNAL_ERROR", message: err?.message || "Failed to update service status" },
      { status: 500 }
    );
  }
}
