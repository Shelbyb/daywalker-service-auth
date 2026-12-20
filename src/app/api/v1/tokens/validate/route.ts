import { NextResponse } from "next/server";
import { dataStore } from "@/lib/data-store";
import { hashToken, isValidTokenFormat } from "@/lib/token";
import { checkRateLimitWindows } from "@/lib/rate-limit";
import { resolveClientIp } from "@/lib/auth";
import { verifyCaller } from "@/lib/caller-allowlist";
import { resolveCaller } from "@/lib/caller-identity";
import { deriveServiceStatus } from "@/lib/service-status";
import { listTokenServices, resolveUsableServices } from "@/lib/token-services";
import { getOrGenerateServiceSecret, deriveLicenseKey } from "@/lib/service-license";
import { recordAudit } from "@/lib/audit";
import { checkServiceQuota, recordServiceQuotaUse } from "@/lib/service-quota";

export async function POST(request: Request) {
  const startTime = Date.now();
  const ip = resolveClientIp(request);
  const userAgent = request.headers.get("user-agent") || "unknown";
  const headerOrigin = request.headers.get("origin");
  const headerReferer = request.headers.get("referer");

  try {
    // Keep the exact bytes: the RFC 9530 Content-Digest covers them
    const rawBody = Buffer.from(await request.arrayBuffer().catch(() => new ArrayBuffer(0)));
    let body: Record<string, any> = {};
    try {
      const parsed = JSON.parse(rawBody.toString("utf8"));
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) body = parsed;
    } catch {
      // handled below as missing fields
    }
    const { token } = body;

    // Recorded for usage analytics only. These headers are caller-controlled, so they
    // never decide access.
    const callerOrigin = headerOrigin || headerReferer || null;

    if (!token) {
      return NextResponse.json(
        {
          valid: false,
          error: "INVALID_REQUEST",
          message: "'token' is required in request body",
        },
        { status: 400 }
      );
    }

    if (!isValidTokenFormat(token)) {
      return NextResponse.json(
        {
          valid: false,
          error: "INVALID_TOKEN",
          message: "Invalid token format",
        },
        { status: 401 }
      );
    }

    // Hash incoming token
    const tokenHash = hashToken(token);

    // Lookup token
    const tokenRecord = await dataStore.findTokenByHash(tokenHash);
    if (!tokenRecord) {
      return NextResponse.json(
        {
          valid: false,
          error: "INVALID_TOKEN",
          message: "Invalid or nonexistent API token",
        },
        { status: 401 }
      );
    }

    // Check status
    if (tokenRecord.status !== "ACTIVE") {
      return NextResponse.json(
        {
          valid: false,
          error: tokenRecord.status === "REVOKED" ? "REVOKED" : tokenRecord.status === "EXPIRED" ? "EXPIRED" : "INVALID_TOKEN",
          message: tokenRecord.status === "REVOKED" ? "Token has been revoked" : `API token is ${tokenRecord.status.toLowerCase()}`,
        },
        { status: 401 }
      );
    }

    // Check expiration
    if (tokenRecord.expiresAt && new Date(tokenRecord.expiresAt).getTime() < Date.now()) {
      return NextResponse.json(
        {
          valid: false,
          error: "EXPIRED",
          message: "API token has expired",
        },
        { status: 401 }
      );
    }

    // Who is calling is proven by their client credentials (access token or signed request), never
    // named in the request. The service being served is the first one both the validated token and
    // the caller's grant cover.
    const caller = await resolveCaller(request, rawBody);
    const tokenServices = await listTokenServices(tokenRecord);
    const candidates = caller.status === "valid" ? tokenServices.filter(caller.covers) : tokenServices;
    let service = candidates[0] ?? null;
    if (candidates.length > 1) {
      const { usable } = await resolveUsableServices(tokenRecord);
      service = candidates.find((c) => usable.some((u) => u.id === c.id)) ?? service;
    }
    const logServiceId = service?.id ?? tokenRecord.serviceId;

    if (caller.status === "invalid") {
      dataStore
        .recordTokenUsage(tokenRecord.id, logServiceId, caller.httpStatus, ip, userAgent, callerOrigin, headerReferer, caller.code, caller.message)
        .catch((err) => console.warn("[Log Error]", err));
      return NextResponse.json({ valid: false, error: caller.code, message: caller.message }, { status: caller.httpStatus });
    }

    // Check if caller's proven domain is revoked
    if (caller.status === "valid" && caller.domain) {
      const isDomainRevoked = await dataStore.isDomainRevoked(caller.domain);
      if (isDomainRevoked) {
        const domainMsg = `Domain '${caller.domain}' has been revoked`;
        dataStore
          .recordTokenUsage(tokenRecord.id, logServiceId, 403, ip, userAgent, callerOrigin, headerReferer, "DOMAIN_REVOKED", domainMsg)
          .catch((err) => console.warn("[Log Error]", err));
        return NextResponse.json({ valid: false, error: "DOMAIN_REVOKED", message: domainMsg }, { status: 403 });
      }
    }

    // Check the token's allowlist (IPs, CIDR ranges, verified domains and wildcards): verified from
    // things a caller can't forge: the edge-reported IP, the domain their credentials prove, or DNS
    if (tokenRecord.allowedOrigins && tokenRecord.allowedOrigins.length > 0) {
      const verified = await verifyCaller(request, tokenRecord.allowedOrigins, caller.status === "valid" ? caller.domain : null);
      if (!verified.allowed) {
        const domainErrorMsg = verified.message;

        dataStore
          .recordTokenUsage(
            tokenRecord.id,
            logServiceId,
            403,
            ip,
            userAgent,
            callerOrigin,
            headerReferer,
            "DOMAIN_MISMATCH",
            domainErrorMsg
          )
          .catch((err) => console.warn("[Log Error]", err));

        return NextResponse.json(
          {
            valid: false,
            error: "DOMAIN_MISMATCH",
            message: domainErrorMsg,
            allowedOrigins: tokenRecord.allowedOrigins,
          },
          { status: 403 }
        );
      }
    }

    if (!service) {
      const message =
        tokenServices.length === 0
          ? "This API token doesn't cover any service"
          : "None of the services this API token covers are included in the calling client's credentials";
      dataStore
        .recordTokenUsage(tokenRecord.id, logServiceId, 403, ip, userAgent, callerOrigin, headerReferer, "SERVICE_NOT_GRANTED", message)
        .catch((err) => console.warn("[Log Error]", err));
      return NextResponse.json({ valid: false, error: "SERVICE_NOT_GRANTED", message }, { status: 403 });
    }

    // Check domain binding: if registered domains exist for this service, the caller's proven domain must match
    if (caller.status === "valid" && caller.domain) {
      const registeredDomains = await dataStore.findRegisteredDomainsForService(service.id);
      if (registeredDomains.length > 0 && !registeredDomains.includes(caller.domain.toLowerCase())) {
        const msg = `Signed domain '${caller.domain}' is not registered for service '${service.name}'`;
        dataStore
          .recordTokenUsage(tokenRecord.id, service.id, 403, ip, userAgent, callerOrigin, headerReferer, "DOMAIN_MISMATCH", msg)
          .catch((err) => console.warn("[Log Error]", err));
        return NextResponse.json({ valid: false, error: "DOMAIN_MISMATCH", message: msg }, { status: 403 });
      }
    }

    const serviceStatus = deriveServiceStatus(service);
    if (serviceStatus === "REVOKED") {
      const message = `Service '${service.name}' has been revoked`;
      dataStore
        .recordTokenUsage(tokenRecord.id, service.id, 403, ip, userAgent, callerOrigin, headerReferer, "SERVICE_REVOKED", message)
        .catch((err) => console.warn("[Log Error]", err));
      await recordAudit({
        action: "token.validate_rejected",
        targetType: "SERVICE",
        targetId: service.id,
        metadata: { serviceSlug: service.slug, keyId: (caller as any).keyId ?? null, domain: caller.status === "valid" ? caller.domain : null, ip, reason: "SERVICE_REVOKED" },
        request,
      }).catch(() => {});
      return NextResponse.json({ valid: false, error: "SERVICE_REVOKED", message }, { status: 403 });
    }

    if (serviceStatus === "SUSPENDED") {
      const message = `Service '${service.name}' is currently suspended`;
      dataStore
        .recordTokenUsage(tokenRecord.id, service.id, 403, ip, userAgent, callerOrigin, headerReferer, "SERVICE_SUSPENDED", message)
        .catch((err) => console.warn("[Log Error]", err));
      return NextResponse.json({ valid: false, error: "SERVICE_SUSPENDED", message }, { status: 403 });
    }

    const tokenOwnerIsAdmin = tokenRecord.user?.role === "ADMIN";
    const stageRejection =
      serviceStatus === "DRAFT"
        ? `Service '${service.name}' is in draft and cannot be used`
        : serviceStatus === "TESTING" && !tokenOwnerIsAdmin
          ? `Service '${service.name}' is in testing and only accepts administrator tokens`
          : null;
    if (stageRejection) {
      dataStore
        .recordTokenUsage(tokenRecord.id, service.id, 403, ip, userAgent, callerOrigin, headerReferer, "STAGE_REJECTION", stageRejection)
        .catch((err) => console.warn("[Log Error]", err));

      return NextResponse.json(
        { valid: false, error: "Forbidden", message: stageRejection },
        { status: 403 }
      );
    }
    const isTesting = serviceStatus === "TESTING";

    // Additional services follow the owner's entitlements (admins aren't limited by them)
    if (service.id !== tokenRecord.serviceId && !tokenOwnerIsAdmin && !(await dataStore.hasEntitlement(tokenRecord.userId, service.id))) {
      const message = `This API token's owner is no longer entitled to service '${service.name}'`;
      dataStore
        .recordTokenUsage(tokenRecord.id, service.id, 403, ip, userAgent, callerOrigin, headerReferer, "NOT_ENTITLED", message)
        .catch((err) => console.warn("[Log Error]", err));

      return NextResponse.json({ valid: false, error: "INVALID_TOKEN", message }, { status: 403 });
    }

    if (!service.isActive) {
      dataStore
        .recordTokenUsage(tokenRecord.id, service.id, 403, ip, userAgent, callerOrigin, headerReferer, "SERVICE_INACTIVE", `Service '${service.name}' is currently inactive`)
        .catch((err) => console.warn("[Log Error]", err));

      return NextResponse.json(
        {
          valid: false,
          error: "Forbidden",
          message: `Service '${service.name}' is currently inactive`,
        },
        { status: 403 }
      );
    }

    // Per-minute and per-hour sliding windows for this token on this service. Each limit
    // comes from the service, falling back to the owner's tier, then a default. A request
    // only counts toward the windows when both allow it.
    // Application plan: a denied request is logged as such, so it never counts toward the usage it's checked against
    const callerKeyId = caller.status === "valid" ? (caller as any).keyId ?? null : null;
    const quota = await checkServiceQuota(service, tokenRecord.userId);
    if (!quota.ok) {
      dataStore
        .recordTokenUsage(tokenRecord.id, service.id, quota.status, ip, userAgent, callerOrigin, headerReferer, quota.code, quota.message, callerKeyId)
        .catch((err) => console.warn("[Log Error]", err));
      return NextResponse.json({ valid: false, error: quota.code, message: quota.message }, { status: quota.status });
    }

    const tier = (tokenRecord.user as any)?.tier;
    const perMinute = service.rateLimitPerMinute || tier?.rateLimitPerMinute || 60;
    const perHour = service.rateLimitPerHour || tier?.rateLimitPerHour || 1000;
    const rateLimitKey = `srv:${service.slug}:tok:${tokenRecord.id}`;
    const limits = await checkRateLimitWindows([
      { name: "minute", identifier: rateLimitKey, limit: perMinute, windowSeconds: 60 },
      { name: "hour", identifier: `${rateLimitKey}:hour`, limit: perHour, windowSeconds: 3600 },
    ]);
    const [minute, hour] = limits.windows;
    const summary = (w: typeof minute) => ({ limit: w.limit, remaining: w.remaining, reset: w.reset });

    const headers = new Headers();
    headers.set("X-RateLimit-Limit", minute.limit.toString());
    headers.set("X-RateLimit-Remaining", minute.remaining.toString());
    headers.set("X-RateLimit-Reset", minute.reset.toString());
    headers.set("RateLimit-Limit", minute.limit.toString());
    headers.set("RateLimit-Remaining", minute.remaining.toString());
    headers.set("RateLimit-Reset", Math.max(0, minute.reset - Math.floor(Date.now() / 1000)).toString());
    headers.set("X-RateLimit-Hourly-Limit", hour.limit.toString());
    headers.set("X-RateLimit-Hourly-Remaining", hour.remaining.toString());
    headers.set("X-RateLimit-Hourly-Reset", hour.reset.toString());
    headers.set("X-Response-Time", `${Date.now() - startTime}ms`);
    if (isTesting) headers.set("X-Service-Stage", "testing");

    const rateLimitExceededMsg = !limits.allowed
      ? `Rate limit of ${limits.windows
          .filter((w) => w.exceeded)
          .map((w) => `${w.limit} req/${w.name === "hour" ? "hour" : "min"}`)
          .join(" and ")} exceeded for service '${service.name}'`
      : null;

    // Async record usage log without blocking response
    dataStore
      .recordTokenUsage(
        tokenRecord.id,
        service.id,
        limits.allowed ? 200 : 429,
        ip,
        userAgent,
        callerOrigin,
        headerReferer,
        limits.allowed ? null : "RATE_LIMITED",
        rateLimitExceededMsg,
        callerKeyId
      )
      .catch((err) => console.warn("[Log Error]", err));

    if (!limits.allowed) {
      headers.set("Retry-After", String(limits.retryAfter ?? 60));
      const exceeded = limits.windows
        .filter((w) => w.exceeded)
        .map((w) => `${w.limit} req/${w.name === "hour" ? "hour" : "min"}`)
        .join(" and ");
      return NextResponse.json(
        {
          valid: false,
          error: "RATE_LIMITED",
          message: `Rate limit of ${exceeded} exceeded for service '${service.name}'`,
          retryAfter: limits.retryAfter,
          rateLimit: summary(minute),
          rateLimitHourly: summary(hour),
        },
        { status: 429, headers }
      );
    }

    // Every service this token can be used for (only worked out when it covers more than one)
    const grantedServices =
      tokenServices.length > 1 ? (await resolveUsableServices(tokenRecord)).usable.map((s) => s.slug) : [service.slug];

    // Derive hourly license key for this service and caller's keyId
    let licenseKey: string | undefined = undefined;
    let licenseExpiresAt: string | undefined = undefined;
    if (callerKeyId) {
      try {
        const { secret } = await getOrGenerateServiceSecret(service);
        const derived = deriveLicenseKey({
          serviceSecret: secret,
          serviceSlug: service.slug,
          keyId: callerKeyId,
        });
        licenseKey = derived.licenseKey;
        licenseExpiresAt = derived.expiresAt;
      } catch (err) {
        console.warn("[License Derivation Error]", err);
      }
    }

    recordServiceQuotaUse(service, tokenRecord.userId).catch(() => {});

    await recordAudit({
      action: "token.validate_success",
      targetType: "SERVICE",
      targetId: service.id,
      metadata: {
        serviceSlug: service.slug,
        keyId: callerKeyId,
        domain: caller.status === "valid" ? caller.domain : null,
        ip,
        tokenId: tokenRecord.id,
      },
      request,
    }).catch(() => {});

    return NextResponse.json(
      {
        valid: true,
        serviceSlug: service.slug,
        services: grantedServices,
        tokenId: tokenRecord.id,
        tenantId: tokenRecord.userId,
        tokenName: tokenRecord.name,
        userId: tokenRecord.userId,
        ...(licenseKey ? { licenseKey, licenseExpiresAt } : {}),
        ...(isTesting ? { stage: "testing" } : {}),
        rateLimit: summary(minute),
        rateLimitHourly: summary(hour),
      },
      { status: 200, headers }
    );
  } catch (err) {
    console.error("[Token Validation Error]", err);
    return NextResponse.json(
      { valid: false, error: "Internal Server Error", message: "Failed to validate token" },
      { status: 500 }
    );
  }
}
