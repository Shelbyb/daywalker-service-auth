import { NextResponse } from "next/server";
import { requireAuth, requireAdmin } from "@/lib/auth";
import { dataStore } from "@/lib/data-store";
import { recordAudit } from "@/lib/audit";
import { isServiceVisibleTo } from "@/lib/service-status";

export async function GET(request: Request) {
  const auth = await requireAuth(request, "tiers:read");
  if (auth.response) {
    return auth.response;
  }

  try {
    const { searchParams } = new URL(request.url);
    const includeArchivedParam = searchParams.get("includeArchived") === "true";
    const statusParam = (searchParams.get("status") || "ALL").toUpperCase();
    const sortByParam = searchParams.get("sortBy") as "price" | "name" | "status" | undefined;
    const sortOrderParam = (searchParams.get("sortOrder") || "asc").toLowerCase() as "asc" | "desc";

    // Non-admins can never see archived tiers
    const isAdmin = auth.user.role === "ADMIN";
    const includeArchived = isAdmin && (includeArchivedParam || statusParam === "ARCHIVED" || statusParam === "ALL");
    const status = isAdmin ? (statusParam as any) : "ACTIVE";

    const allTiers = await dataStore.listTiers({
      includeArchived,
      status: status !== "ALL" ? status : undefined,
      sortBy: sortByParam || "price",
      sortOrder: sortOrderParam,
    });
    // Hide DRAFT / TESTING services nested under each tier from non-admins
    const tiers = isAdmin
      ? allTiers
      : allTiers.map((t) => ({
          ...t,
          services: t.services?.filter((s) => isServiceVisibleTo(s, auth.user.role)),
        }));

    return NextResponse.json({
      success: true,
      tiers,
    });
  } catch (err) {
    console.error("[List Tiers Error]", err);
    return NextResponse.json(
      { error: "Internal Server Error", message: "Failed to list tiers" },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  const adminAuth = await requireAdmin(request, "tiers:write");
  if (adminAuth.response) {
    return adminAuth.response;
  }

  try {
    const body = await request.json();
    const {
      name,
      slug,
      description,
      price,
      billingFrequency,
      rateLimitPerMinute,
      rateLimitPerHour,
      maxTokensPerUser,
      isDefault,
      isActive,
      isArchived,
      status,
      serviceIds,
    } = body;

    if (!name || !slug) {
      return NextResponse.json(
        { error: "Bad Request", message: "Tier name and slug are required" },
        { status: 400 }
      );
    }

    const cleanSlug = slug.toLowerCase().trim().replace(/[^a-z0-9_-]/g, "-");
    const existing = await dataStore.getTierBySlug(cleanSlug);
    if (existing) {
      return NextResponse.json(
        { error: "Conflict", message: `A tier with slug '${cleanSlug}' already exists` },
        { status: 409 }
      );
    }

    const tier = await dataStore.createTier({
      name: name.trim(),
      slug: cleanSlug,
      description: description?.trim() || null,
      price: price !== undefined ? Number(price) : 0,
      billingFrequency: billingFrequency || "FREE",
      rateLimitPerMinute: rateLimitPerMinute !== undefined ? Number(rateLimitPerMinute) : 60,
      rateLimitPerHour: rateLimitPerHour !== undefined ? Number(rateLimitPerHour) : 1000,
      maxTokensPerUser: maxTokensPerUser !== undefined ? Number(maxTokensPerUser) : 5,
      isDefault: Boolean(isDefault),
      isActive: isActive !== undefined ? Boolean(isActive) : undefined,
      isArchived: isArchived !== undefined ? Boolean(isArchived) : undefined,
      status: status,
      serviceIds: Array.isArray(serviceIds) ? serviceIds : undefined,
    });

    await recordAudit({
      action: "tier.create",
      targetType: "tier",
      targetId: tier.id,
      metadata: { name: tier.name, slug: tier.slug, price: tier.price },
      auth: adminAuth.auth,
      request,
    });

    return NextResponse.json(
      {
        success: true,
        message: "Billing tier created successfully",
        tier,
      },
      { status: 201 }
    );
  } catch (err: any) {
    console.error("[Create Tier Error]", err);
    return NextResponse.json(
      { error: "Bad Request", message: err.message || "Failed to create tier" },
      { status: 400 }
    );
  }
}
