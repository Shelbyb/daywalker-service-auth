import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { normalizeRegion, resolveConsentForApplication } from "@/lib/consent";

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
  const app = await prisma.application.findUnique({ where: { uuid: applicationUuid }, select: { id: true, status: true, disabledAt: true } });
  if (!app || app.status !== "ACTIVE" || app.disabledAt) {
    return NextResponse.json({ error: "Not Found", message: "Application not found" }, { status: 404 });
  }

  const region = normalizeRegion(request.headers.get("cf-region-code") ?? request.headers.get("cf-ipcountry") ?? params.get("region"));
  const consent = await resolveConsentForApplication(app.id, region);
  return NextResponse.json(
    { success: true, consent: { enabled: consent.enabled, text: consent.text, fingerprintEnabled: consent.fingerprintEnabled } },
    { headers: { "Cache-Control": "no-store" } }
  );
}
