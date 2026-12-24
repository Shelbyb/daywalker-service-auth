import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { getManagedApplication } from "@/lib/applications";
import { getOrCreateDraft, saveDraft } from "@/lib/storefront-draft";

type Params = { params: Promise<{ id: string }> };

/** GET — the unpublished storefront draft. Starts as a copy of the live storefront the first time. */
export async function GET(request: Request, { params }: Params) {
  const auth = await requireAuth(request, "applications:read");
  if (auth.response) return auth.response;

  const { id } = await params;
  const application = await getManagedApplication(auth.user, id);
  if (!application) return NextResponse.json({ error: "Not Found", message: "Application not found" }, { status: 404 });

  return NextResponse.json({ draft: await getOrCreateDraft(application.id) });
}

/** PUT — saves the draft. Nothing changes for buyers until it is published. */
export async function PUT(request: Request, { params }: Params) {
  const auth = await requireAuth(request, "applications:write");
  if (auth.response) return auth.response;

  const { id } = await params;
  const application = await getManagedApplication(auth.user, id);
  if (!application) return NextResponse.json({ error: "Not Found", message: "Application not found" }, { status: 404 });

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ error: "Bad Request", message: "Request body must be JSON" }, { status: 400 });

  const result = await saveDraft(application.id, body);
  if (!result.ok) return NextResponse.json({ error: "Bad Request", message: result.message }, { status: 400 });
  return NextResponse.json({ success: true, draft: result.draft });
}
