import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { normalizeRegion, resolveConsentForApplication } from "@/lib/consent";
import { corsHeadersFor } from "@/lib/cors";

export const dynamic = "force-dynamic";

/**
 * GET ?applicationUuid=…&region=… — what the SDK or a hosted page should show: whether the consent
 * form is on for this visitor's region, its text, and whether fingerprinting is offered. Public, read-only.
 */
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const applicationUuid = params.get("applicationUuid");
  if (!applicationUuid) {
    return NextResponse.json({ error: "Bad Request", message: "applicationUuid is required" }, { status: 400 });
  }
  const app = await prisma.application.findUnique({
    where: { uuid: applicationUuid },
    select: { id: true, status: true, disabledAt: true, allowedOrigins: true },
  });
  const cors = corsHeadersFor(request.headers.get("origin"), app?.allowedOrigins ?? [], false);
  if (!app || app.status !== "ACTIVE" || app.disabledAt) {
    return NextResponse.json({ error: "Not Found", message: "Application not found" }, { status: 404, headers: cors });
  }

  const region = normalizeRegion(request.headers.get("cf-region-code") ?? request.headers.get("cf-ipcountry") ?? params.get("region"));
  const consent = await resolveConsentForApplication(app.id, region);
  return NextResponse.json(
    { success: true, consent: { enabled: consent.enabled, text: consent.text, fingerprintEnabled: consent.fingerprintEnabled } },
    { headers: { "Cache-Control": "no-store", ...cors } }
  );
}

/** Preflight for browsers on registered sites. */
export async function OPTIONS(request: Request) {
  const uuid = new URL(request.url).searchParams.get("applicationUuid");
  const app = uuid ? await prisma.application.findUnique({ where: { uuid }, select: { allowedOrigins: true } }) : null;
  return new NextResponse(null, { status: 204, headers: corsHeadersFor(request.headers.get("origin"), app?.allowedOrigins ?? [], false) });
}
