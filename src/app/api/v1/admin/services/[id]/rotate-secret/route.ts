import { NextResponse } from "next/server";
import { requireAdmin, resolveClientIp } from "@/lib/auth";
import { dataStore } from "@/lib/data-store";
import { recordAudit } from "@/lib/audit";
import { rotateServiceSecret } from "@/lib/service-license";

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

  try {
    await rotateServiceSecret(service.id);
    await recordAudit({
      action: "admin.service_secret_rotated",
      targetType: "SERVICE",
      targetId: service.id,
      request,
      metadata: {
        serviceSlug: service.slug,
        ip,
      },
    });

    return NextResponse.json({
      ok: true,
      serviceSlug: service.slug,
      rotatedAt: new Date().toISOString(),
    });
  } catch (err: any) {
    console.error("[Rotate Service Secret Error]", err);
    return NextResponse.json(
      { error: "INTERNAL_ERROR", message: err?.message || "Failed to rotate service secret" },
      { status: 500 }
    );
  }
}
