import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { authenticateClientCredential } from "@/lib/auth";
import { issueClientBearer, LICENSE_SCOPE } from "@/lib/client-bearer";

export const dynamic = "force-dynamic";

/**
 * POST /api/v1/licenses/token — exchanges the application's client credentials (X-Client-Id and
 * X-Client-Secret, or Basic auth) for a short-lived bearer token. The credentials need the
 * `licenses:validate` scope and must be linked to an application.
 */
export async function POST(request: Request) {
  const auth = await authenticateClientCredential(request, LICENSE_SCOPE);
  if (auth.response) return auth.response;

  const credential = await prisma.clientCredential.findUnique({
    where: { id: auth.credential.id },
    select: { applicationId: true },
  });
  if (!credential?.applicationId) {
    return NextResponse.json({ error: "Forbidden", message: "These client credentials are not linked to an application" }, { status: 403 });
  }

  const { token, expiresIn } = await issueClientBearer(auth.credential.id);
  return NextResponse.json(
    { access_token: token, token_type: "Bearer", expires_in: expiresIn, scope: LICENSE_SCOPE },
    { status: 200, headers: { "Cache-Control": "no-store", Pragma: "no-cache" } }
  );
}
