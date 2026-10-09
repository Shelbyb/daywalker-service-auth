import { NextResponse } from "next/server";
import { requireAuth, requireAdmin } from "@/lib/auth";
import { dataStore } from "@/lib/data-store";
import { recordAudit } from "@/lib/audit";
import { isServiceStatus, isServiceVisibleTo } from "@/lib/service-status";

interface Params {
  params: Promise<{ id: string }>;
}

export async function GET(request: Request, { params }: Params) {
  const auth = await requireAuth(request, "services:read");
  if (auth.response) {
    return auth.response;
  }

  const { id } = await params;
  const service = await dataStore.getServiceById(id);

  // Hidden (DRAFT / TESTING) services 404 for non-admins so they can't be enumerated
  if (!service || !isServiceVisibleTo(service, auth.user.role)) {
    return NextResponse.json(
      { error: "Not Found", message: "Service not found" },
      { status: 404 }
    );
  }

  return NextResponse.json({ success: true, service });
}

export async function PATCH(request: Request, { params }: Params) {
  const adminAuth = await requireAdmin(request, "services:write");
  if (adminAuth.response) {
    return adminAuth.response;
  }

  const { id } = await params;
  const body = await request.json();

  const existing = await dataStore.getServiceById(id);
  if (!existing) {
    return NextResponse.json(
      { error: "Not Found", message: "Service not found" },
      { status: 404 }
    );
  }

  if (body.status !== undefined && !isServiceStatus(body.status)) {
    return NextResponse.json(
      { error: "Bad Request", message: "status must be one of ACTIVE, INACTIVE, ARCHIVED, DRAFT, TESTING" },
      { status: 400 }
    );
  }

  try {
    const updated = await dataStore.updateService(id, {
      name: body.name !== undefined ? body.name.trim() : undefined,
      description: body.description !== undefined ? body.description?.trim() : undefined,
      rateLimitPerMinute:
        body.rateLimitPerMinute !== undefined ? Number(body.rateLimitPerMinute) : undefined,
      rateLimitPerHour:
        body.rateLimitPerHour !== undefined ? Number(body.rateLimitPerHour) : undefined,
      maxTokensPerUser:
        body.maxTokensPerUser !== undefined ? Number(body.maxTokensPerUser) : undefined,
      isExclusiveTier:
        body.isExclusiveTier !== undefined ? Boolean(body.isExclusiveTier) : undefined,
      isActive: body.isActive !== undefined ? Boolean(body.isActive) : undefined,
      isArchived: body.isArchived !== undefined ? Boolean(body.isArchived) : undefined,
      status: body.status,
      tierIds: Array.isArray(body.tierIds) ? body.tierIds : undefined,
    });

    await recordAudit({
      action: "service.update",
      targetType: "service",
      targetId: id,
      metadata: {
        name: existing.name,
        slug: existing.slug,
        changedFields: Object.keys(body ?? {}).filter((k) => body[k] !== undefined),
      },
      auth: adminAuth.auth,
      request,
    });

    return NextResponse.json({
      success: true,
      message: "Service updated successfully",
      service: updated,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: "Bad Request", message: err.message || "Failed to update service" },
      { status: 400 }
    );
  }
}

export async function DELETE(request: Request, { params }: Params) {
  const adminAuth = await requireAdmin(request, "services:write");
  if (adminAuth.response) {
    return adminAuth.response;
  }

  const { id } = await params;
  const existing = await dataStore.getServiceById(id);
  if (!existing) {
    return NextResponse.json(
      { error: "Not Found", message: "Service not found" },
      { status: 404 }
    );
  }

  await dataStore.deleteService(id);

  await recordAudit({
    action: "service.delete",
    targetType: "service",
    targetId: id,
    metadata: { name: existing.name, slug: existing.slug },
    auth: adminAuth.auth,
    request,
  });

  return NextResponse.json({
    success: true,
    message: "Service deleted successfully",
  });
}
