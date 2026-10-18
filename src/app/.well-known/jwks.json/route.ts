import { NextResponse } from "next/server";
import { getJwks } from "@/lib/access-tokens";

export const dynamic = "force-dynamic";

/** GET /.well-known/jwks.json — Daywalker Auth's public access-token signing keys (RFC 7517). */
export async function GET() {
  return NextResponse.json(await getJwks(), {
    headers: { "Cache-Control": "public, max-age=3600" },
  });
}
