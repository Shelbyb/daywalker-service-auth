import { NextResponse } from "next/server";
import { validateLicense } from "@/lib/licenses";
import { resolveClientBearer } from "@/lib/client-bearer";
import { limitsFor } from "@/lib/licenses";

export const dynamic = "force-dynamic";

/**
 * POST { token, feature? } with `Authorization: Bearer dwb_...` (from POST /api/v1/licenses/token).
 * The bearer identifies the application. Returns valid/reason for the license token, and that
 * application's expiry and features (and whether `feature` is granted).
 */
export async function POST(request: Request) {
  const caller = await resolveClientBearer(request);
  if (!caller) {
    return NextResponse.json(
      { error: "Unauthorized", message: "A valid bearer token is required. Get one from POST /api/v1/licenses/token." },
      { status: 401, headers: { "WWW-Authenticate": 'Bearer error="invalid_token"', "Cache-Control": "no-store" } }
    );
  }

  const body = (await request.json().catch(() => ({}))) as { token?: unknown; applicationUuid?: unknown; feature?: unknown };
  if (typeof body.token !== "string" || body.token.length === 0 || body.token.length > 8192) {
    return NextResponse.json({ error: "Bad Request", message: "token is required" }, { status: 400 });
  }
  if (body.feature !== undefined && typeof body.feature !== "string") {
    return NextResponse.json({ error: "Bad Request", message: "feature must be a string" }, { status: 400 });
  }
  if (body.applicationUuid !== undefined && body.applicationUuid !== caller.applicationUuid) {
    return NextResponse.json(
      { error: "Forbidden", message: "This bearer token belongs to a different application" },
      { status: 403, headers: { "Cache-Control": "no-store" } }
    );
  }

  const result = await validateLicense({
    token: body.token,
    applicationUuid: caller.applicationUuid,
    feature: body.feature as string | undefined,
  });
  // Every response carries the limit status, so the application can show it even when nothing is enforced.
  const limits = result.valid ? await limitsFor(result.licenseId) : null;
  return NextResponse.json({ ...result, limits }, { status: 200, headers: { "Cache-Control": "no-store" } });
}
