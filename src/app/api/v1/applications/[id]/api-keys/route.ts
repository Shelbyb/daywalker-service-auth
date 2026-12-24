import { withIdempotency } from "@/lib/idempotency";
import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { createApiKey, getManagedApplication, listApiKeys } from "@/lib/applications";

type Params = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Params) {
  const auth = await requireAuth(request, "applications:read");
  if (auth.response) return auth.response;

  const { id } = await params;
  const application = await getManagedApplication(auth.user, id);
  if (!application) {
    return NextResponse.json({ error: "Not Found", message: "Application not found" }, { status: 404 });
  }
  return NextResponse.json({ success: true, apiKeys: await listApiKeys(application.id) });
}

/** POST /api/v1/applications/:id/api-keys — returns the API key once. */
async function handlePost(request: Request, { params }: Params) {
  const auth = await requireAuth(request, "applications:write");
  if (auth.response) return auth.response;

  const { id } = await params;
  const application = await getManagedApplication(auth.user, id);
  if (!application) {
    return NextResponse.json({ error: "Not Found", message: "Application not found" }, { status: 404 });
  }

  let name = "API key";
  try {
    const body = await request.json();
    if (typeof body?.name === "string" && body.name.trim()) name = body.name.trim().slice(0, 100);
  } catch {
    // An empty body is allowed and uses the default name.
  }

  const apiKey = await createApiKey(application.id, name);
  return NextResponse.json(
    { success: true, apiKey, message: "Store the apiKey now. It cannot be shown again." },
    { status: 201 }
  );
}

// The response returns the API key once, so it is not stored for replay.
export const POST = withIdempotency(handlePost, { storeBody: false });
