import { NextResponse } from "next/server";
import { getPublicStatus } from "@/lib/integrations/public-status";

export const dynamic = "force-dynamic";

/**
 * GET /api/v1/status — coarse public platform status.
 *
 * Unauthenticated on purpose: a consumer whose validation calls are failing needs to know whether
 * the fault is theirs or ours. The payload is states only, never infrastructure detail. The
 * underlying checks are already cached for 60s, and the response repeats that so a status page
 * refresh loop cannot turn into load.
 */
export async function GET() {
  const status = await getPublicStatus();
  return NextResponse.json(status, {
    status: 200,
    headers: { "Cache-Control": "public, max-age=30, stale-while-revalidate=60" },
  });
}
