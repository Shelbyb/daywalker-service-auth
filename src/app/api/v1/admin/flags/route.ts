import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { listFlags } from "@/lib/site-controls";

export const dynamic = "force-dynamic";

/** GET — every feature flag. Administrators only. */
export async function GET(request: Request) {
  const adminAuth = await requireAdmin(request, "settings:read");
  if (adminAuth.response) return adminAuth.response;
  return NextResponse.json({ success: true, flags: await listFlags() }, { headers: { "Cache-Control": "no-store" } });
}
