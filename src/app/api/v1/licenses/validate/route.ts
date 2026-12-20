import { NextResponse } from "next/server";
import { validateLicense } from "@/lib/licenses";

export const dynamic = "force-dynamic";

/**
 * POST { token, applicationUuid?, feature? } — checks a license token.
 * The token is the credential: it is signed, so only the platform can make one. Returns valid/reason,
 * and, when applicationUuid is sent, that application's expiry and features (and whether `feature` is granted).
 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as {
    token?: unknown;
    applicationUuid?: unknown;
    feature?: unknown;
  };
  if (typeof body.token !== "string" || body.token.length === 0 || body.token.length > 8192) {
    return NextResponse.json({ error: "Bad Request", message: "token is required" }, { status: 400 });
  }
  if (body.applicationUuid !== undefined && typeof body.applicationUuid !== "string") {
    return NextResponse.json({ error: "Bad Request", message: "applicationUuid must be a string" }, { status: 400 });
  }
  if (body.feature !== undefined && typeof body.feature !== "string") {
    return NextResponse.json({ error: "Bad Request", message: "feature must be a string" }, { status: 400 });
  }
  const result = await validateLicense({
    token: body.token,
    applicationUuid: body.applicationUuid as string | undefined,
    feature: body.feature as string | undefined,
  });
  return NextResponse.json(result, { status: 200, headers: { "Cache-Control": "no-store" } });
}
