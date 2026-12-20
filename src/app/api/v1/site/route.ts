import { NextResponse } from "next/server";
import { getAuthUser } from "@/lib/auth";
import { getPublicSiteState } from "@/lib/site-controls";

export const dynamic = "force-dynamic";

/** GET — enabled feature flags and the site banners that apply to the caller. Read-only and public. */
export async function GET(request: Request) {
  const user = await getAuthUser(request);
  const state = await getPublicSiteState(Boolean(user));
  return NextResponse.json({ success: true, ...state }, { headers: { "Cache-Control": "no-store" } });
}
