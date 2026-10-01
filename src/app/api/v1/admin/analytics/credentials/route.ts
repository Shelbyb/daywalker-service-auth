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

    const analytics = await dataStore.getClientCredentialsAnalytics(period);

    return NextResponse.json({
      success: true,
      ...analytics,
    });
  } catch (err) {
    console.error("[Credentials Analytics Error]", err);
    return NextResponse.json(
      { error: "Internal Server Error", message: "Failed to aggregate client credentials analytics" },
      { status: 500 }
    );
  }
}
