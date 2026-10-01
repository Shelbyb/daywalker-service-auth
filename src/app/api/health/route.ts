import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getIsValkeyConnected } from "@/lib/valkey";

export const dynamic = "force-dynamic";

/**
 * Liveness/readiness probe for load balancers (e.g. DigitalOcean App Platform).
 * Returns 503 when the database is unreachable.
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
    { status: database ? "ok" : "degraded", database, valkey: getIsValkeyConnected() },
    { status: database ? 200 : 503, headers: { "Cache-Control": "no-store" } }
  );
}
