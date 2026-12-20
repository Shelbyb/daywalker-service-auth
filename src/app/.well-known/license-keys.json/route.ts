import { NextResponse } from "next/server";
import { loadSigningKeys, publicJwks } from "@/lib/license-token";

export const dynamic = "force-dynamic";

/** Public keys that verify license tokens (no private parts). Clients cache these and check tokens offline. */
export async function GET() {
  return NextResponse.json(publicJwks(loadSigningKeys()), {
    headers: { "Cache-Control": "public, max-age=3600" },
  });
}
