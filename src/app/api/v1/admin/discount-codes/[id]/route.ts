import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { setDiscountCodeActive, DiscountNotFoundError } from "@/lib/discount-codes";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** PATCH — body { active: boolean }. Switches a code off or on. Administrators only; audited. */
export async function PATCH(request: Request, { params }: Params) {
  const adminAuth = await requireAdmin(request, "settings:write");
  if (adminAuth.response) return adminAuth.response;

  const { id } = await params;
  let body: { active?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Bad Request", message: "Request body must be JSON" }, { status: 400 });
  }
  if (typeof body.active !== "boolean") {
    return NextResponse.json({ error: "Bad Request", message: "active must be true or false" }, { status: 400 });
  }
  try {
    const code = await setDiscountCodeActive(id, body.active, adminAuth.auth, request);
    return NextResponse.json({ success: true, code });
  } catch (err) {
    if (err instanceof DiscountNotFoundError) return NextResponse.json({ error: "Not Found", message: err.message }, { status: 404 });
    console.error("[Admin Update Discount Code Error]", err);
    return NextResponse.json({ error: "Internal Server Error", message: "Failed to update discount code" }, { status: 500 });
  }
}
