import { NextResponse } from "next/server";
import { resolveHostedApplicationUuid } from "@/lib/hosted-domains";

export const dynamic = "force-dynamic";

/**
 * GET ?host=… — which application serves a hosted-page hostname. The proxy calls this for requests
 * that arrive on a generated or custom domain. Public; returns only the application's public uuid.
 */
export async function GET(request: Request) {
  const host = new URL(request.url).searchParams.get("host");
  const uuid = await resolveHostedApplicationUuid(host);
  if (!uuid) {
    return NextResponse.json({ error: "Not Found", message: "No hosted page for that address" }, { status: 404 });
  }
  return NextResponse.json({ uuid }, { headers: { "Cache-Control": "private, max-age=60" } });
}
