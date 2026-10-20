import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getIsValkeyConnected } from "@/lib/valkey";
import { getBuildInfo, getUptimeSeconds } from "@/lib/build-info";

export const dynamic = "force-dynamic";

/**
 * Liveness/readiness probe for load balancers (e.g. DigitalOcean App Platform).
 * Returns 503 when the database is unreachable.
 *
 * The build metadata is here so that verifying a deploy is one request: it identifies the release,
 * never the infrastructure. Consumer-facing health lives at /api/v1/status instead.
 */
export async function GET() {
  let database = false;
  try {
    await prisma.$queryRaw`SELECT 1`;
    database = true;
  } catch {
    database = false;
  }

  return NextResponse.json(
    {
      status: database ? "ok" : "degraded",
      database,
      valkey: getIsValkeyConnected(),
      ...getBuildInfo(),
      uptime: getUptimeSeconds(),
    },
    { status: database ? 200 : 503, headers: { "Cache-Control": "no-store" } }
  );
}
