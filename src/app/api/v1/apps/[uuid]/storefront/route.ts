import { NextResponse } from "next/server";
import { getStorefront } from "@/lib/storefront";

type Params = { params: Promise<{ uuid: string }> };

// Read-only public data, so embedded storefronts on other sites may fetch it
const CORS = { "Access-Control-Allow-Origin": "*", "Cache-Control": "public, max-age=60" };

export async function GET(_request: Request, { params }: Params) {
  const { uuid } = await params;
  const storefront = await getStorefront(uuid);
  if (!storefront) {
    return NextResponse.json({ error: "Not Found", message: "Storefront not found" }, { status: 404, headers: CORS });
  }
  return NextResponse.json({ success: true, ...storefront }, { headers: CORS });
}
