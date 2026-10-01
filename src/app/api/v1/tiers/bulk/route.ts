import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { dataStore } from "@/lib/data-store";
import { recordAudit } from "@/lib/audit";

export async function POST(request: Request) {
  const adminAuth = await requireAdmin(request, "tiers:write");
  if (adminAuth.response) {
    return adminAuth.response;
  }

  try {
    const body = await request.json();
    const { tierId, serviceIds, action = "set" } = body;

    if (!tierId || !Array.isArray(serviceIds)) {
      return NextResponse.json(
        {
          error: "Bad Request",
          message: "'tierId' and 'serviceIds' array are required",
        },
        { status: 400 }
      );
    }

    const tier = await dataStore.getTierById(tierId);
    if (!tier) {
      return NextResponse.json(
        { error: "Not Found", message: `Tier with ID '${tierId}' not found` },
        { status: 404 }
      );
    }

    if (action === "set") {
      await dataStore.bulkUpdateServicesForTier(tierId, serviceIds);
    } else {
      await dataStore.bulkUpdateTiersForServices(serviceIds, tierId, action as any);
    }

    const updatedTier = await dataStore.getTierById(tierId);

    await recordAudit({
      action: "tier.bulk_update",
      targetType: "tier",
      targetId: tierId,
      metadata: {
        name: tier.name,
        slug: tier.slug,
        mode: action,
        serviceCount: serviceIds.length,
        serviceIds,
      },
      auth: adminAuth.auth,
      request,
    });

    return NextResponse.json({
      success: true,
      message: `Successfully bulk updated ${serviceIds.length} services for tier '${tier.name}'`,
      tier: updatedTier,
    });
  } catch (err) {
    console.error("[Bulk Update Tier Services Error]", err);
    return NextResponse.json(
      { error: "Internal Server Error", message: "Failed to bulk update tier services" },
      { status: 500 }
    );
  }
}
