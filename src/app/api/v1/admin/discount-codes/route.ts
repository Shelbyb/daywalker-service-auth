import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { createDiscountCode, listDiscountCodes, DiscountValidationError, DiscountNotFoundError } from "@/lib/discount-codes";

export const dynamic = "force-dynamic";

/** GET — every discount code. Administrators only. */
export async function GET(request: Request) {
  const adminAuth = await requireAdmin(request, "settings:read");
  if (adminAuth.response) return adminAuth.response;
  return NextResponse.json({ success: true, codes: await listDiscountCodes() }, { headers: { "Cache-Control": "no-store" } });
}

/**
 * POST — body { code, percentOff, applicationId?, maxRedemptions?, expiresAt? }.
 * An applicationId limits the code to signups for that application. Administrators only; audited.
 */
export async function POST(request: Request) {
  const adminAuth = await requireAdmin(request, "settings:write");
  if (adminAuth.response) return adminAuth.response;

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Bad Request", message: "Request body must be JSON" }, { status: 400 });
  }
  try {
    const code = await createDiscountCode(
      {
        code: body.code,
        percentOff: body.percentOff,
        applicationId: typeof body.applicationId === "string" ? body.applicationId : null,
        maxRedemptions: (body.maxRedemptions as number | null | undefined) ?? null,
        expiresAt: (body.expiresAt as string | null | undefined) ?? null,
      },
      adminAuth.auth,
      request
    );
    return NextResponse.json({ success: true, code }, { status: 201 });
  } catch (err) {
    if (err instanceof DiscountValidationError) return NextResponse.json({ error: "Bad Request", message: err.message }, { status: 400 });
    if (err instanceof DiscountNotFoundError) return NextResponse.json({ error: "Not Found", message: err.message }, { status: 404 });
    console.error("[Admin Create Discount Code Error]", err);
    return NextResponse.json({ error: "Internal Server Error", message: "Failed to create discount code" }, { status: 500 });
  }
}
