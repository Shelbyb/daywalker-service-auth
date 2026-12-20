import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { ControlValidationError, setBanner } from "@/lib/site-controls";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ audience: string }> };

/** PUT — body { enabled: boolean, message?: string } for the ALL, AUTHENTICATED or ANONYMOUS slot. Administrators only; audited. */
export async function PUT(request: Request, { params }: Params) {
  const adminAuth = await requireAdmin(request, "settings:write");
  if (adminAuth.response) return adminAuth.response;

  const { audience } = await params;
  let body: { enabled?: unknown; message?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Bad Request", message: "Request body must be JSON" }, { status: 400 });
  }
  if (typeof body.enabled !== "boolean") {
    return NextResponse.json({ error: "Bad Request", message: "enabled must be true or false" }, { status: 400 });
  }
  if (body.message !== undefined && body.message !== null && typeof body.message !== "string") {
    return NextResponse.json({ error: "Bad Request", message: "message must be a string" }, { status: 400 });
  }

  try {
    const banner = await setBanner(audience, { enabled: body.enabled, message: (body.message as string | undefined) ?? "" }, adminAuth.auth, request);
    return NextResponse.json({ success: true, banner });
  } catch (err) {
    if (err instanceof ControlValidationError) {
      return NextResponse.json({ error: "Bad Request", message: err.message }, { status: 400 });
    }
    console.error("[Admin Set Banner Error]", err);
    return NextResponse.json({ error: "Internal Server Error", message: "Failed to update banner" }, { status: 500 });
  }
}
