import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { getManagedApplication, revokeApiKey } from "@/lib/applications";

type Params = { params: Promise<{ id: string; keyId: string }> };

/** DELETE /api/v1/applications/:id/api-keys/:keyId — permanently revokes the key. */
export async function DELETE(request: Request, { params }: Params) {
  const auth = await requireAuth(request, "applications:write");
  if (auth.response) return auth.response;

  const { id, keyId } = await params;
  const application = await getManagedApplication(auth.user, id);
  if (!application) {
    return NextResponse.json({ error: "Not Found", message: "Application not found" }, { status: 404 });
  }

  const revoked = await revokeApiKey(application.id, keyId);
  if (!revoked) {
    return NextResponse.json({ error: "Not Found", message: "API key not found" }, { status: 404 });
  }
  return NextResponse.json({ success: true, apiKey: revoked });
}
