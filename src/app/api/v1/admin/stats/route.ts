import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { getPlatformStats } from "@/lib/admin-platform";

export const dynamic = "force-dynamic";

/** GET — platform-wide counts: users, applications, subscriptions, 30-day usage and recent audit events. Administrators only. */
export async function GET(request: Request) {
  const adminAuth = await requireAdmin(request, "settings:read");
  if (adminAuth.response) return adminAuth.response;

  try {
    const stats = await getPlatformStats();
    return NextResponse.json({ success: true, stats }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("[Admin Stats Error]", err);
    return NextResponse.json({ error: "Internal Server Error", message: "Failed to load platform stats" }, { status: 500 });
  }
}
