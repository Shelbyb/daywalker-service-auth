import { NextResponse } from "next/server";
import { handleLicenseRequest } from "@/lib/license/router";
import { licenseDeps } from "@/lib/license/service";

/**
 * License API (/v1/*, rewritten from /v1/* to /api/v1/*). Routes are matched in lib/license/router.ts,
 * so the static routes in this folder (entitlements, webhooks/stripe, ...) keep precedence.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function handle(req: Request): Promise<Response> {
  try {
    return await handleLicenseRequest(req, await licenseDeps());
  } catch (err) {
    console.error("[License] configuration error", (err as Error).message);
    return NextResponse.json({ error: { code: "internal", message: "license service is not configured" } }, { status: 500 });
  }
}

export { handle as GET, handle as PUT, handle as POST };
