import { withIdempotency } from "@/lib/idempotency";
import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { createApplication, listApplications } from "@/lib/applications";

export async function GET(request: Request) {
  const auth = await requireAuth(request, "applications:read");
  if (auth.response) return auth.response;

  try {
    const applications = await listApplications(auth.user);
    return NextResponse.json({ success: true, applications });
  } catch (err) {
    console.error("[List Applications Error]", err);
    return NextResponse.json({ error: "Internal Server Error", message: "Failed to list applications" }, { status: 500 });
  }
}

async function handlePost(request: Request) {
  const auth = await requireAuth(request, "applications:write");
  if (auth.response) return auth.response;

  let body: { name?: unknown; description?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Bad Request", message: "Request body must be JSON" }, { status: 400 });
  }

  if (typeof body.name !== "string" || !body.name.trim() || body.name.trim().length > 100) {
    return NextResponse.json({ error: "Bad Request", message: "name is required (1–100 characters)" }, { status: 400 });
  }
  if (body.description !== undefined && body.description !== null && (typeof body.description !== "string" || body.description.length > 500)) {
    return NextResponse.json({ error: "Bad Request", message: "description must be a string up to 500 characters" }, { status: 400 });
  }

  try {
    const application = await createApplication(auth.user, {
      name: body.name.trim(),
      description: typeof body.description === "string" ? body.description.trim() || null : null,
    });
    return NextResponse.json({ success: true, application }, { status: 201 });
  } catch (err) {
    console.error("[Create Application Error]", err);
    return NextResponse.json({ error: "Internal Server Error", message: "Failed to create application" }, { status: 500 });
  }
}

export const POST = withIdempotency(handlePost);
