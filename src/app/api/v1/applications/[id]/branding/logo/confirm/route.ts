import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { getManagedApplication } from "@/lib/applications";
import { setDraftLogo } from "@/lib/storefront-draft";
import { createLogoBlurDataUrl, readLogoBytes, verifyUploadedLogo } from "@/lib/s3-logos";

type Params = { params: Promise<{ id: string }> };

/** POST { key } — verifies the uploaded object (size, type, magic bytes) and only then sets it as the logo. */
export async function POST(request: Request, { params }: Params) {
  const auth = await requireAuth(request, "applications:write");
  if (auth.response) return auth.response;

  const { id } = await params;
  const application = await getManagedApplication(auth.user, id);
  if (!application) return NextResponse.json({ error: "Not Found", message: "Application not found" }, { status: 404 });

  const body = (await request.json().catch(() => null)) as { key?: unknown } | null;
  if (typeof body?.key !== "string") return NextResponse.json({ error: "Bad Request", message: "key is required" }, { status: 400 });

  try {
    const result = await verifyUploadedLogo(application.uuid, body.key);
    if (!result.ok) return NextResponse.json({ error: "Bad Request", message: result.message }, { status: 400 });
    const blur = await createLogoBlurDataUrl(await readLogoBytes(body.key));
    // The logo goes to the draft and reaches the live storefront when the draft is published
    await setDraftLogo(application.id, result.publicUrl, blur);
    return NextResponse.json({ success: true, branding: { logoUrl: result.publicUrl, logoBlurDataUrl: blur } });
  } catch (err) {
    console.error("[Logo Confirm Error]", err);
    return NextResponse.json({ error: "Internal Server Error", message: "Could not verify the upload" }, { status: 500 });
  }
}
