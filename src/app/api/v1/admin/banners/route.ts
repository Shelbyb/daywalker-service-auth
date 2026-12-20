import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { listBanners } from "@/lib/site-controls";

export const dynamic = "force-dynamic";

/** GET — the three banner slots (ALL, AUTHENTICATED, ANONYMOUS). Administrators only. */
export async function GET(request: Request) {
  const adminAuth = await requireAdmin(request, "settings:read");
  if (adminAuth.response) return adminAuth.response;
  return NextResponse.json({ success: true, banners: await listBanners() }, { headers: { "Cache-Control": "no-store" } });
}
