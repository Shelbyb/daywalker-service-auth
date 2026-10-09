import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { getIntegrationStatus } from "@/lib/integrations/status";

export const dynamic = "force-dynamic";

/**
 * GET ?refresh=1 — health of Stripe, Twilio, email, the database, and Valkey.
 * Cached for 60 seconds unless `refresh` is set.
 */
export async function GET(request: Request) {
  const adminAuth = await requireAdmin(request, "settings:read");
  if (adminAuth.response) return adminAuth.response;

  const refresh = new URL(request.url).searchParams.get("refresh") === "1";
  const report = await getIntegrationStatus({ refresh });
  return NextResponse.json({ success: true, ...report }, { headers: { "Cache-Control": "no-store" } });
}
