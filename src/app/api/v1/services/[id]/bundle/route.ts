import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { dataStore } from "@/lib/data-store";
import { resolveCaller } from "@/lib/caller-identity";
import { resolveClientIp } from "@/lib/auth";
import { deriveServiceStatus } from "@/lib/service-status";
import { recordAudit } from "@/lib/audit";
import { getOrGenerateServiceSecret, deriveLicenseKey, sealConfigBundle } from "@/lib/service-license";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const ip = resolveClientIp(request);
  const rawBody = Buffer.from(await request.arrayBuffer().catch(() => new ArrayBuffer(0)));
  const params = await context.params;
  const rawParam = params.id?.trim();
  const slug = rawParam?.toLowerCase();

  if (!slug) {
    return NextResponse.json(
      { error: "INVALID_REQUEST", message: "Service identifier or slug is required" },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const caller = await resolveCaller(request, rawBody);
  if (caller.status === "none" || caller.status === "invalid") {
    return NextResponse.json(
      { error: caller.status === "invalid" ? caller.code : "UNAUTHORIZED", message: caller.status === "invalid" ? caller.message : "Client credentials required" },
      { status: caller.status === "invalid" ? caller.httpStatus : 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  const service = (await dataStore.getServiceBySlug(slug)) || (await dataStore.getServiceById(rawParam));
  if (!service) {
    return NextResponse.json(
      { error: "SERVICE_NOT_FOUND", message: `Service '${slug}' not found` },
      { status: 404, headers: { "Cache-Control": "no-store" } }
    );
  }

  if (!caller.covers(service)) {
    return NextResponse.json(
      { error: "SERVICE_NOT_GRANTED", message: `Caller credentials do not cover service '${slug}'` },
      { status: 403, headers: { "Cache-Control": "no-store" } }
    );
  }

  // Check if caller's domain is revoked
  if (caller.domain && (await dataStore.isDomainRevoked(caller.domain))) {
    return NextResponse.json(
      { error: "DOMAIN_REVOKED", message: `Domain '${caller.domain}' has been revoked` },
      { status: 403, headers: { "Cache-Control": "no-store" } }
    );
  }

  // Check domain binding: if registered domains exist for this service, caller domain must match
  if (caller.domain) {
    const registeredDomains = await dataStore.findRegisteredDomainsForService(service.id);
    if (registeredDomains.length > 0 && !registeredDomains.includes(caller.domain.toLowerCase())) {
      return NextResponse.json(
        { error: "DOMAIN_MISMATCH", message: `Signed domain '${caller.domain}' is not registered for service '${service.name}'` },
        { status: 403, headers: { "Cache-Control": "no-store" } }
      );
    }
  }

  const serviceStatus = deriveServiceStatus(service);
  if (serviceStatus === "REVOKED") {
    await recordAudit({
      action: "service.bundle_rejected",
      targetType: "SERVICE",
      targetId: service.id,
      metadata: { serviceSlug: service.slug, keyId: (caller as any).keyId ?? null, domain: caller.domain ?? null, ip, reason: "SERVICE_REVOKED" },
      request,
    }).catch(() => {});
    return NextResponse.json(
      { error: "SERVICE_REVOKED", message: `Service '${service.name}' has been revoked` },
      { status: 403, headers: { "Cache-Control": "no-store" } }
    );
  }

  if (serviceStatus === "SUSPENDED") {
    return NextResponse.json(
      { error: "SERVICE_SUSPENDED", message: `Service '${service.name}' is currently suspended` },
      { status: 403, headers: { "Cache-Control": "no-store" } }
    );
  }

  if (!service.isActive || serviceStatus === "ARCHIVED") {
    return NextResponse.json(
      { error: "SERVICE_INACTIVE", message: `Service '${service.name}' is inactive` },
      { status: 403, headers: { "Cache-Control": "no-store" } }
    );
  }

  const callerKeyId = (caller as any).keyId;
  if (!callerKeyId) {
    return NextResponse.json(
      { error: "INVALID_CREDENTIALS", message: "Client key ID could not be identified from credentials" },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  const { secret } = await getOrGenerateServiceSecret(service);
  const derived = deriveLicenseKey({
    serviceSecret: secret,
    serviceSlug: service.slug,
    keyId: callerKeyId,
  });

  const payload = {
    serviceSlug: service.slug,
    dataKeySalt: crypto.randomBytes(16).toString("hex"),
    features: {
      exclusiveTier: !!service.isExclusiveTier,
      stage: service.stage ?? "LIVE",
      rateLimitPerMinute: service.rateLimitPerMinute,
      rateLimitPerHour: service.rateLimitPerHour,
    },
    issuedAt: new Date().toISOString(),
    expiresAt: derived.expiresAt,
  };

  const bundle = sealConfigBundle(derived.licenseKey, payload);

  await recordAudit({
    action: "service.bundle_fetch",
    targetType: "SERVICE",
    targetId: service.id,
    metadata: {
      serviceSlug: service.slug,
      keyId: callerKeyId,
      domain: caller.domain,
      ip,
    },
    request,
  }).catch(() => {});

  return NextResponse.json(
    {
      serviceSlug: service.slug,
      bundle,
      issuedAt: payload.issuedAt,
      expiresAt: derived.expiresAt,
    },
    { status: 200, headers: { "Cache-Control": "no-store", Pragma: "no-cache" } }
  );
}
