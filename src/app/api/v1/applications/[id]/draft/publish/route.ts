import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { getManagedApplication } from "@/lib/applications";
import { publishDraft } from "@/lib/storefront-draft";

type Params = { params: Promise<{ id: string }> };

/** POST — copies the draft into the live storefront, which the .host address and the public store serve. */
export async function POST(request: Request, { params }: Params) {
  const auth = await requireAuth(request, "applications:write");
  if (auth.response) return auth.response;

  const { id } = await params;
  const application = await getManagedApplication(auth.user, id);
  if (!application) return NextResponse.json({ error: "Not Found", message: "Application not found" }, { status: 404 });

  const published = await publishDraft(application.id);
  return NextResponse.json({ success: true, published: { displayName: published.displayName, features: published.features.length } });
}
