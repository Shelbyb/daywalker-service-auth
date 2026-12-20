import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { getAuthUser } from "@/lib/auth";
import {
  normalizeRegion,
  resolveConsentForApplication,
  readVisitorCookie,
  newVisitorId,
  visitorSetCookieHeader,
  recordConsentedVisitor,
  accountVisitorMember,
  fingerprintVisitorId,
  isFingerprint,
} from "@/lib/consent";
import { corsHeadersFor } from "@/lib/cors";

export const dynamic = "force-dynamic";

/**
 * POST { applicationUuid, consent?, fingerprint?, region? } — records the visitor's answer to the consent form.
 *
 * Signed-in user (the site's own session):
 *   Identified by a hash of the account id the site already holds. Counted once per month whether they
 *   accepted or declined. No cookie and no fingerprint is set for them.
 * Anonymous, consent: true:
 *   Fingerprint identifier if the platform and the form allow it and a valid fingerprint is sent;
 *   otherwise a random first-party cookie identifier for the month. Counted once per month.
 * Anonymous, consent: false or not given:
 *   Nothing is issued, stored or counted.
 *
 * If the form is off for the visitor's region, or the platform has consent turned off, nothing is
 * issued or counted for anyone.
 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as {
    applicationUuid?: unknown;
    consent?: unknown;
    fingerprint?: unknown;
    region?: unknown;
  };
  if (typeof body.applicationUuid !== "string" || (body.consent !== undefined && typeof body.consent !== "boolean")) {
    return NextResponse.json(
      { error: "Bad Request", message: "applicationUuid is required and consent, when sent, must be true or false" },
      { status: 400 }
    );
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

  const region = normalizeRegion(
    request.headers.get("cf-region-code") ?? request.headers.get("cf-ipcountry") ?? (typeof body.region === "string" ? body.region : null)
  );
  const consent = await resolveConsentForApplication(app.id, region);
  const headers = { "Cache-Control": "no-store", ...cors };

  if (!consent.enabled) {
    return NextResponse.json({ success: true, identified: false, reason: consent.reason }, { headers });
  }

  // Signed-in users: the site's own account id, hashed, counted whatever they answered. No cookie.
  const user = await getAuthUser(request).catch(() => null);
  if (user) {
    const counted = await recordConsentedVisitor(app.id, accountVisitorMember(app.id, user.id));
    return NextResponse.json({ success: true, identified: false, signedIn: true, counted }, { headers });
  }

  if (body.consent !== true) {
    return NextResponse.json({ success: true, identified: false, reason: "declined" }, { headers });
  }

  // Anonymous and consenting: fingerprint when allowed, otherwise the cookie identifier.
  if (consent.fingerprintEnabled && isFingerprint(body.fingerprint)) {
    const counted = await recordConsentedVisitor(app.id, fingerprintVisitorId(app.id, body.fingerprint));
    return NextResponse.json({ success: true, identified: true, method: "fingerprint", counted }, { headers });
  }

  const visitorId = readVisitorCookie(request.headers.get("cookie")) ?? newVisitorId();
  const counted = await recordConsentedVisitor(app.id, visitorId);
  const response = NextResponse.json({ success: true, identified: true, method: "cookie", counted }, { headers });
  response.headers.append("Set-Cookie", visitorSetCookieHeader(visitorId));
  return response;
}

/** Preflight for browsers on registered sites. Allows the cookie to be sent cross-origin. */
export async function OPTIONS(request: Request) {
  const uuid = new URL(request.url).searchParams.get("applicationUuid");
  const app = uuid ? await prisma.application.findUnique({ where: { uuid }, select: { allowedOrigins: true } }) : null;
  return new NextResponse(null, { status: 204, headers: corsHeadersFor(request.headers.get("origin"), app?.allowedOrigins ?? [], true) });
}
