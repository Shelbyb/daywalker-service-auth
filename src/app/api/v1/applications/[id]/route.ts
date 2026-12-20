import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { getManagedApplication, updateApplication } from "@/lib/applications";

type Params = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Params) {
  const auth = await requireAuth(request, "applications:read");
  if (auth.response) return auth.response;

  const { id } = await params;
  const application = await getManagedApplication(auth.user, id);
  if (!application) {
    return NextResponse.json({ error: "Not Found", message: "Application not found" }, { status: 404 });
  }
  return NextResponse.json({ success: true, application });
}

export async function PATCH(request: Request, { params }: Params) {
  const auth = await requireAuth(request, "applications:write");
  if (auth.response) return auth.response;

  const { id } = await params;
  const application = await getManagedApplication(auth.user, id);
  if (!application) {
    return NextResponse.json({ error: "Not Found", message: "Application not found" }, { status: 404 });
  }

  let body: { name?: unknown; description?: unknown; status?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Bad Request", message: "Request body must be JSON" }, { status: 400 });
  }

  const data: Parameters<typeof updateApplication>[1] = {};
  if (body.name !== undefined) {
    if (typeof body.name !== "string" || !body.name.trim() || body.name.trim().length > 100) {
      return NextResponse.json({ error: "Bad Request", message: "name must be 1–100 characters" }, { status: 400 });
    }
    data.name = body.name.trim();
  }
  if (body.description !== undefined) {
    if (body.description !== null && (typeof body.description !== "string" || body.description.length > 500)) {
      return NextResponse.json({ error: "Bad Request", message: "description must be a string up to 500 characters" }, { status: 400 });
    }
    data.description = typeof body.description === "string" ? body.description.trim() || null : null;
  }
  if (body.status !== undefined) {
    if (body.status !== "ACTIVE" && body.status !== "REVOKED") {
      return NextResponse.json({ error: "Bad Request", message: "status must be ACTIVE or REVOKED" }, { status: 400 });
    }
    data.status = body.status;
  }

  const updated = await updateApplication(id, data);
  return NextResponse.json({ success: true, application: updated });
}
