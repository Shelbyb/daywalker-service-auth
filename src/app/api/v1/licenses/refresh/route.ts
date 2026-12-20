import { NextResponse } from "next/server";
import { refreshLicense } from "@/lib/licenses";
import { badString, readJson, requireBearer, NO_STORE } from "../_shared";

export const dynamic = "force-dynamic";

/**
 * POST { token } — the daily check. Returns a fresh token built from the license's current entitlements
 * and the current limit status. An expired token can't be refreshed.
 */
export async function POST(request: Request) {
  const caller = await requireBearer(request);
  if (caller instanceof NextResponse) return caller;
  const body = await readJson(request);
  const bad = badString(body, "token", 8192);
  if (bad) return bad;

  const result = await refreshLicense({ token: body.token as string, applicationUuid: caller.applicationUuid });
  if (!result.ok) {
    return NextResponse.json({ error: result.error, message: result.message, reason: result.reason }, { status: result.status, headers: NO_STORE });
  }
  return NextResponse.json({ token: result.token, limits: result.limits }, { status: 200, headers: NO_STORE });
}
