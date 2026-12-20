import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { ControlValidationError, setFlag } from "@/lib/site-controls";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ key: string }> };

/** PUT — body { enabled: boolean, description?: string }. Creates the flag if needed. Administrators only; audited. */
export async function PUT(request: Request, { params }: Params) {
  const adminAuth = await requireAdmin(request, "settings:write");
  if (adminAuth.response) return adminAuth.response;

  const { key } = await params;
  let body: { enabled?: unknown; description?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Bad Request", message: "Request body must be JSON" }, { status: 400 });
  }
  if (typeof body.enabled !== "boolean") {
    return NextResponse.json({ error: "Bad Request", message: "enabled must be true or false" }, { status: 400 });
  }
  if (body.description !== undefined && body.description !== null && typeof body.description !== "string") {
    return NextResponse.json({ error: "Bad Request", message: "description must be a string" }, { status: 400 });
  }

  try {
    const flag = await setFlag(key, { enabled: body.enabled, description: (body.description as string | null | undefined) ?? undefined }, adminAuth.auth, request);
    return NextResponse.json({ success: true, flag });
  } catch (err) {
    if (err instanceof ControlValidationError) {
      return NextResponse.json({ error: "Bad Request", message: err.message }, { status: 400 });
    }
    console.error("[Admin Set Flag Error]", err);
    return NextResponse.json({ error: "Internal Server Error", message: "Failed to update flag" }, { status: 500 });
  }
}
