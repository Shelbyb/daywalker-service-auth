import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { dataStore } from "@/lib/data-store";

export async function GET(request: Request) {
  const adminAuth = await requireAdmin(request, "analytics:read");
  if (adminAuth.response) {
    return adminAuth.response;
  }

  try {
    const { searchParams } = new URL(request.url);
    const period = searchParams.get("period") || "7d";

    const originsAnalytics = await dataStore.getOriginsAnalytics(period);

    return NextResponse.json({
      success: true,
      ...originsAnalytics,
    });
  } catch (err) {
    console.error("[Origins Analytics Error]", err);
    return NextResponse.json(
      { error: "Internal Server Error", message: "Failed to aggregate caller origins analytics" },
      { status: 500 }
    );
  }
}
