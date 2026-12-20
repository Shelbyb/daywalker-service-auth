import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { getManagedApplication } from "@/lib/applications";
import { createLogoUpload } from "@/lib/s3-logos";

type Params = { params: Promise<{ id: string }> };

/** POST — returns a short-lived presigned PUT URL for one logo. The browser uploads directly to S3. */
export async function POST(request: Request, { params }: Params) {
  const auth = await requireAuth(request, "applications:write");
  if (auth.response) return auth.response;

  const { id } = await params;
  const application = await getManagedApplication(auth.user, id);
  if (!application) return NextResponse.json({ error: "Not Found", message: "Application not found" }, { status: 404 });

  const body = (await request.json().catch(() => null)) as { contentType?: unknown; sizeBytes?: unknown } | null;
  try {
    const result = await createLogoUpload(application.uuid, body?.contentType, body?.sizeBytes);
    if (!result.ok) return NextResponse.json({ error: "Bad Request", message: result.message }, { status: 400 });
    return NextResponse.json({ success: true, key: result.key, uploadUrl: result.uploadUrl, expiresIn: result.expiresIn });
  } catch (err) {
    console.error("[Logo Upload URL Error]", err);
    return NextResponse.json({ error: "Internal Server Error", message: "Logo storage is unavailable" }, { status: 500 });
  }
}
