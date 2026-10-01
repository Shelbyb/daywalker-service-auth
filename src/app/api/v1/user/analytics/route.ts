import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { dataStore } from "@/lib/data-store";

export async function GET(request: Request) {
  const auth = await requireAuth(request, "tokens:read");
  if (auth.response) {
    return auth.response;
  }

  try {
    const { searchParams } = new URL(request.url);
    const serviceId = searchParams.get("serviceId") || undefined;
    const period = searchParams.get("period") || searchParams.get("window") || "7d";
    const targetUserId = searchParams.get("userId");

    // Standard user can only query their own analytics; Admins can optionally pass userId
    const effectiveUserId =
      auth.user.role === "ADMIN" && targetUserId ? targetUserId : auth.user.id;

    const analytics = await dataStore.getUserAnalytics(effectiveUserId, {
      serviceId,
      period,
    });

    return NextResponse.json({
      success: true,
      analytics,
    });
  } catch (err) {
    console.error("[User Analytics API Error]", err);
    return NextResponse.json(
      { error: "Internal Server Error", message: "Failed to load user analytics" },
      { status: 500 }
    );
  }
}
