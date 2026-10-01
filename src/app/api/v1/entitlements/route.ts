import { NextResponse } from "next/server";
import { requireAuth, requireAdmin } from "@/lib/auth";
import { dataStore } from "@/lib/data-store";
import { recordAudit } from "@/lib/audit";

export async function GET(request: Request) {
  const auth = await requireAuth(request, "entitlements:read");
  if (auth.response) {
    return auth.response;
  }

  try {
    const { searchParams } = new URL(request.url);
    const targetUserId = searchParams.get("userId");

    // Standard user can only list their own entitlements
    const queryUserId =
      auth.user.role === "ADMIN" ? (targetUserId || undefined) : auth.user.id;

    const entitlements = await dataStore.listEntitlements(queryUserId);

    return NextResponse.json({
      success: true,
      entitlements,
    });
  } catch (err) {
    console.error("[List Entitlements Error]", err);
    return NextResponse.json(
      { error: "Internal Server Error", message: "Failed to list entitlements" },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  const adminAuth = await requireAdmin(request, "entitlements:write");
  if (adminAuth.response) {
    return adminAuth.response;
  }

  try {
    const body = await request.json();
    const { userId, serviceId } = body;

    if (!userId || !serviceId) {
      return NextResponse.json(
        { error: "Bad Request", message: "userId and serviceId are required" },
        { status: 400 }
      );
    }

    const service = await dataStore.getServiceById(serviceId);
    if (!service) {
      return NextResponse.json(
        { error: "Not Found", message: "Service not found" },
        { status: 404 }
      );
    }

    const entitlement = await dataStore.grantEntitlement(userId, serviceId);

    await recordAudit({
      action: "entitlement.grant",
      targetType: "user",
      targetId: userId,
      metadata: { serviceId, serviceName: service.name, serviceSlug: service.slug },
      auth: adminAuth.auth,
      request,
    });

    return NextResponse.json(
      {
        success: true,
        message: "Entitlement granted successfully",
        entitlement,
      },
      { status: 201 }
    );
  } catch (err) {
    console.error("[Grant Entitlement Error]", err);
    return NextResponse.json(
      { error: "Internal Server Error", message: "Failed to grant entitlement" },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request) {
  const adminAuth = await requireAdmin(request, "entitlements:write");
  if (adminAuth.response) {
    return adminAuth.response;
  }

  try {
    const { searchParams } = new URL(request.url);
    let userId = searchParams.get("userId");
    let serviceId = searchParams.get("serviceId");

    if (!userId || !serviceId) {
      try {
        const body = await request.json();
        userId = userId || body.userId;
        serviceId = serviceId || body.serviceId;
      } catch {
        // Body might be empty
      }
    }

    if (!userId || !serviceId) {
      return NextResponse.json(
        { error: "Bad Request", message: "userId and serviceId are required" },
        { status: 400 }
      );
    }

    await dataStore.revokeEntitlement(userId, serviceId);

    await recordAudit({
      action: "entitlement.revoke",
      targetType: "user",
      targetId: userId,
      metadata: { serviceId },
      auth: adminAuth.auth,
      request,
    });

    return NextResponse.json({
      success: true,
      message: "Entitlement revoked successfully",
    });
  } catch (err) {
    console.error("[Revoke Entitlement Error]", err);
    return NextResponse.json(
      { error: "Internal Server Error", message: "Failed to revoke entitlement" },
      { status: 500 }
    );
  }
}
