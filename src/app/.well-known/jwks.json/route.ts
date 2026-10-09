import { NextResponse } from "next/server";
import { getLeaseJwks } from "@/lib/lease-keys";

export const dynamic = "force-dynamic";

/** GET /.well-known/jwks.json — Daywalker Auth's public lease-signing keys (RFC 7517). */
export async function GET() {
  return NextResponse.json(await getLeaseJwks(), {
    headers: { "Cache-Control": "public, max-age=3600" },
  });
}
