import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { ApplicationNotFoundError, setApplicationDisabled } from "@/lib/admin-platform";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const MAX_REASON_LENGTH = 500;

/**
 * PATCH /api/v1/admin/applications/:uuid — body { disabled: boolean, reason?: string }.
 * A disabled application's linked services and checkout refuse requests. Re-enabling clears the reason.
 * Administrators only; every change is audited.
 */
export async function PATCH(request: Request, { params }: Params) {
  const adminAuth = await requireAdmin(request, "users:write");
  if (adminAuth.response) return adminAuth.response;

  const { id } = await params;

  let body: { disabled?: unknown; reason?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Bad Request", message: "Request body must be JSON" }, { status: 400 });
  }
  if (typeof body.disabled !== "boolean") {
    return NextResponse.json({ error: "Bad Request", message: "disabled must be true or false" }, { status: 400 });
  }
  if (body.reason !== undefined && body.reason !== null && typeof body.reason !== "string") {
    return NextResponse.json({ error: "Bad Request", message: "reason must be a string" }, { status: 400 });
  }
  if (typeof body.reason === "string" && body.reason.length > MAX_REASON_LENGTH) {
    return NextResponse.json({ error: "Bad Request", message: `reason must be at most ${MAX_REASON_LENGTH} characters` }, { status: 400 });
  }

  try {
    const application = await setApplicationDisabled(
      id,
      { disabled: body.disabled, reason: (body.reason as string | null | undefined) ?? null },
      adminAuth.auth,
      request
    );
    return NextResponse.json({ success: true, application });
  } catch (err) {
    if (err instanceof ApplicationNotFoundError) {
      return NextResponse.json({ error: "Not Found", message: "Application not found" }, { status: 404 });
    }
    console.error("[Admin Update Application Error]", err);
    return NextResponse.json({ error: "Internal Server Error", message: "Failed to update application" }, { status: 500 });
  }
}
