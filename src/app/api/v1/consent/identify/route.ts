import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import {
  normalizeRegion,
  resolveConsentForApplication,
  readVisitorCookie,
  newVisitorId,
  visitorSetCookieHeader,
  recordConsentedVisitor,
} from "@/lib/consent";
import { corsHeadersFor } from "@/lib/cors";

export const dynamic = "force-dynamic";

/**
 * POST { applicationUuid, consent, region? } — records the visitor's answer to the consent form.
 *
 * consent: true  → the visitor gets a random first-party identifier for this month (cookie) and is
 *                  counted once for the month in this application's unique-visitor total.
 * consent: false → no identifier is issued or stored, and the visitor isn't counted. Nothing is kept
 *                  about someone who declined.
 *
 * If the form is off for the visitor's region, or the platform has consent turned off, no identifier
 * is issued either.
 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as { applicationUuid?: unknown; consent?: unknown; region?: unknown };
  if (typeof body.applicationUuid !== "string" || typeof body.consent !== "boolean") {
    return NextResponse.json({ error: "Bad Request", message: "applicationUuid and consent (true or false) are required" }, { status: 400 });
  }

  const app = await prisma.application.findUnique({
    where: { uuid: body.applicationUuid },
    select: { id: true, status: true, disabledAt: true, allowedOrigins: true },
  });
  // Credentials are allowed, so the origin must be exact. Unregistered origins get no CORS headers.
  const cors = corsHeadersFor(request.headers.get("origin"), app?.allowedOrigins ?? [], true);
  if (!app || app.status !== "ACTIVE" || app.disabledAt) {
    return NextResponse.json({ error: "Not Found", message: "Application not found" }, { status: 404, headers: cors });
  }

  const region = normalizeRegion(request.headers.get("cf-region-code") ?? request.headers.get("cf-ipcountry") ?? (typeof body.region === "string" ? body.region : null));
  const consent = await resolveConsentForApplication(app.id, region);

  if (!consent.enabled || body.consent === false) {
    return NextResponse.json(
      { success: true, identified: false, reason: consent.enabled ? "declined" : consent.reason },
      { headers: { "Cache-Control": "no-store", ...cors } }
    );
  }

  const visitorId = readVisitorCookie(request.headers.get("cookie")) ?? newVisitorId();
  const counted = await recordConsentedVisitor(app.id, visitorId);
  const response = NextResponse.json(
    { success: true, identified: true, counted },
    { headers: { "Cache-Control": "no-store", ...cors } }
  );
  response.headers.append("Set-Cookie", visitorSetCookieHeader(visitorId));
  return response;
}

/** Preflight for browsers on registered sites. Allows the cookie to be sent cross-origin. */
export async function OPTIONS(request: Request) {
  const uuid = new URL(request.url).searchParams.get("applicationUuid");
  const app = uuid ? await prisma.application.findUnique({ where: { uuid }, select: { allowedOrigins: true } }) : null;
  return new NextResponse(null, { status: 204, headers: corsHeadersFor(request.headers.get("origin"), app?.allowedOrigins ?? [], true) });
}
