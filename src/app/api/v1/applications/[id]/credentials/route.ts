import { withIdempotency } from "@/lib/idempotency";
import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { createApplicationCredential, getManagedApplication } from "@/lib/applications";

type Params = { params: Promise<{ id: string }> };

/** POST /api/v1/applications/:id/credentials — returns the client secret once. */
async function handlePost(request: Request, { params }: Params) {
  const auth = await requireAuth(request, "applications:write");
  if (auth.response) return auth.response;

  const { id } = await params;
  const application = await getManagedApplication(auth.user, id);
  if (!application) {
    return NextResponse.json({ error: "Not Found", message: "Application not found" }, { status: 404 });
  }

  let name = "Client credential";
  try {
    const body = await request.json();
    if (typeof body?.name === "string" && body.name.trim()) name = body.name.trim().slice(0, 100);
  } catch {
    // An empty body is allowed and uses the default name.
  }

  const credential = await createApplicationCredential(application.id, name);
  return NextResponse.json(
    {
      success: true,
      credential,
      message: "Store the clientSecret now. It cannot be shown again.",
    },
    { status: 201 }
  );
}

// The response returns the client secret once, so it is not stored for replay.
export const POST = withIdempotency(handlePost, { storeBody: false });
