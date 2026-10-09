import { NextResponse } from "next/server";
import { requireAuth, requireAdmin } from "@/lib/auth";
import { dataStore } from "@/lib/data-store";
import { recordAudit } from "@/lib/audit";
import { isServiceVisibleTo } from "@/lib/service-status";

interface Params {
  params: Promise<{ id: string }>;
}

export async function GET(request: Request, { params }: Params) {
  const auth = await requireAuth(request, "tiers:read");
  if (auth.response) {
    return auth.response;
  }

  const { id } = await params;
  const tier = await dataStore.getTierById(id);

  if (!tier) {
    return NextResponse.json(
      { error: "Not Found", message: "Tier not found" },
      { status: 404 }
    );
  }

  // Hide DRAFT / TESTING services nested under the tier from non-admins
  const visibleTier =
    auth.user.role === "ADMIN"
      ? tier
      : { ...tier, services: tier.services?.filter((s) => isServiceVisibleTo(s, auth.user.role)) };

  return NextResponse.json({ success: true, tier: visibleTier });
}

export async function PATCH(request: Request, { params }: Params) {
  const adminAuth = await requireAdmin(request, "tiers:write");
  if (adminAuth.response) {
    return adminAuth.response;
  }

  const { id } = await params;
  const body = await request.json();

  const existing = await dataStore.getTierById(id);
  if (!existing) {
    return NextResponse.json(
      { error: "Not Found", message: "Tier not found" },
      { status: 404 }
    );
  }

  const updated = await dataStore.updateTier(id, {
    name: body.name !== undefined ? body.name.trim() : undefined,
    slug: body.slug !== undefined ? body.slug.trim().toLowerCase().replace(/[^a-z0-9_-]/g, "-") : undefined,
    description: body.description !== undefined ? body.description?.trim() : undefined,
    price: body.price !== undefined ? Number(body.price) : undefined,
    billingFrequency: body.billingFrequency !== undefined ? body.billingFrequency : undefined,
    rateLimitPerMinute:
      body.rateLimitPerMinute !== undefined ? Number(body.rateLimitPerMinute) : undefined,
    rateLimitPerHour:
      body.rateLimitPerHour !== undefined ? Number(body.rateLimitPerHour) : undefined,
    maxTokensPerUser:
      body.maxTokensPerUser !== undefined ? Number(body.maxTokensPerUser) : undefined,
    isDefault: body.isDefault !== undefined ? Boolean(body.isDefault) : undefined,
    isActive: body.isActive !== undefined ? Boolean(body.isActive) : undefined,
    isArchived: body.isArchived !== undefined ? Boolean(body.isArchived) : undefined,
    status: body.status,
    serviceIds: Array.isArray(body.serviceIds) ? body.serviceIds : undefined,
  });

  await recordAudit({
    action: "tier.update",
    targetType: "tier",
    targetId: id,
    metadata: {
      name: existing.name,
      slug: existing.slug,
      changedFields: Object.keys(body ?? {}).filter((k) => body[k] !== undefined),
      ...(body.price !== undefined ? { price: { from: existing.price, to: Number(body.price) } } : {}),
    },
    auth: adminAuth.auth,
    request,
  });

  return NextResponse.json({
    success: true,
    message: "Billing tier updated successfully",
    tier: updated,
  });
}

export async function DELETE(request: Request, { params }: Params) {
  const adminAuth = await requireAdmin(request, "tiers:write");
  if (adminAuth.response) {
    return adminAuth.response;
  }

  const { id } = await params;
  const existing = await dataStore.getTierById(id);
  if (!existing) {
    return NextResponse.json(
      { error: "Not Found", message: "Tier not found" },
      { status: 404 }
    );
  }

  if (existing.isDefault) {
    return NextResponse.json(
      { error: "Forbidden", message: "Cannot delete the default billing tier" },
      { status: 403 }
    );
  }

  await dataStore.deleteTier(id);

  await recordAudit({
    action: "tier.delete",
    targetType: "tier",
    targetId: id,
    metadata: { name: existing.name, slug: existing.slug },
    auth: adminAuth.auth,
    request,
  });

  return NextResponse.json({
    success: true,
    message: "Billing tier deleted successfully",
  });
}
