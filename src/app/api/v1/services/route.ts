import { NextResponse } from "next/server";
import { requireAuth, requireAdmin } from "@/lib/auth";
import { dataStore } from "@/lib/data-store";
import { recordAudit } from "@/lib/audit";

export async function GET(request: Request) {
  const auth = await requireAuth(request, "services:read");
  if (auth.response) {
    return auth.response;
  }

  try {
    const { searchParams } = new URL(request.url);
    const includeArchivedParam = searchParams.get("includeArchived") === "true";
    const statusParam = (searchParams.get("status") || "ALL").toUpperCase();
    const sortBy = searchParams.get("sortBy") || undefined;
    const sortOrder = (searchParams.get("sortOrder") || "desc").toLowerCase() as "asc" | "desc";

    const isAdmin = auth.user.role === "ADMIN";
    // Non-admins can NEVER view archived services
    const includeArchived = isAdmin && (includeArchivedParam || statusParam === "ARCHIVED" || statusParam === "ALL");
    const status = isAdmin ? (statusParam as any) : undefined;

    const services = await dataStore.listServices({
      includeArchived,
      status: status !== "ALL" ? status : undefined,
      sortBy,
      sortOrder,
    });

    return NextResponse.json({
      success: true,
      services,
    });
  } catch (err) {
    console.error("[List Services Error]", err);
    return NextResponse.json(
      { error: "Internal Server Error", message: "Failed to list services" },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  const adminAuth = await requireAdmin(request, "services:write");
  if (adminAuth.response) {
    return adminAuth.response;
  }

  try {
    const body = await request.json();
    const {
      name,
      slug,
      description,
      rateLimitPerMinute,
      rateLimitPerHour,
      maxTokensPerUser,
      isExclusiveTier,
      isActive,
      isArchived,
      status,
      tierIds,
    } = body;

    if (!name || !slug) {
      return NextResponse.json(
        { error: "Bad Request", message: "Service name and slug are required" },
        { status: 400 }
      );
    }

    const cleanSlug = slug.toLowerCase().trim().replace(/[^a-z0-9_-]/g, "-");

    const existing = await dataStore.getServiceBySlug(cleanSlug);
    if (existing) {
      return NextResponse.json(
        { error: "Conflict", message: `A service with slug '${cleanSlug}' already exists` },
        { status: 409 }
      );
    }

    const service = await dataStore.createService({
      name: name.trim(),
      slug: cleanSlug,
      description: description?.trim() || null,
      rateLimitPerMinute: Number(rateLimitPerMinute) || 60,
      rateLimitPerHour: Number(rateLimitPerHour) || 1000,
      maxTokensPerUser: maxTokensPerUser !== undefined ? Number(maxTokensPerUser) : 5,
      isExclusiveTier: Boolean(isExclusiveTier),
      isActive: isActive !== false,
      isArchived: Boolean(isArchived),
      status,
      tierIds: Array.isArray(tierIds) ? tierIds : undefined,
    });

    await recordAudit({
      action: "service.create",
      targetType: "service",
      targetId: service.id,
      metadata: { name: service.name, slug: service.slug },
      auth: adminAuth.auth,
      request,
    });

    return NextResponse.json(
      {
        success: true,
        message: "Service created successfully",
        service,
      },
      { status: 201 }
    );
  } catch (err: any) {
    console.error("[Create Service Error]", err);
    return NextResponse.json(
      { error: "Bad Request", message: err.message || "Failed to create service" },
      { status: 400 }
    );
  }
}
