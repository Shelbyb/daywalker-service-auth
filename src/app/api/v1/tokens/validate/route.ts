import { NextResponse } from "next/server";
import { dataStore } from "@/lib/data-store";
import { hashToken, isValidTokenFormat } from "@/lib/token";
import { checkRateLimitWindows } from "@/lib/rate-limit";
import { resolveClientIp } from "@/lib/auth";
import { isCallerAllowed, resolveTrustedClientIp, claimedHostsFrom, parseAllowlistEntry } from "@/lib/caller-allowlist";
import { verifyHttpSignature } from "@/lib/http-signature";
import { deriveServiceStatus } from "@/lib/service-status";
import { listTokenServices, resolveUsableServices } from "@/lib/token-services";

/** Does the allowlist contain entries that need a proven hostname (domains / wildcards)? */
function hasDomainEntries(allowlist: string[]): boolean {
  return allowlist.some((e) => {
    const kind = parseAllowlistEntry(e).kind;
    return kind === "domain" || kind === "wildcard";
  });
}

export async function POST(request: Request) {
  const startTime = Date.now();
  const ip = resolveClientIp(request);
  const userAgent = request.headers.get("user-agent") || "unknown";
  const headerOrigin = request.headers.get("origin");
  const headerReferer = request.headers.get("referer");
  // Allowlists are verified from headers only: the connecting IP from our edge (which a
  // caller can't fake), and hostnames the caller proves by domain signature or DNS
  const trustedIp = resolveTrustedClientIp(request);
  const claimedHosts = claimedHostsFrom(request);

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
    const { token, serviceSlug } = body;

    // Recorded for usage analytics only. These headers are caller-controlled, so they
    // never decide access.
    const callerOrigin = headerOrigin || headerReferer || null;

    if (!token || !serviceSlug) {
      return NextResponse.json(
        {
          valid: false,
          error: "INVALID_REQUEST",
          message: "Both 'token' and 'serviceSlug' are required in request body",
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

    // One token can cover several services: pick the one being asked about
    const tokenServices = await listTokenServices(tokenRecord);
    const requestedSlug = String(serviceSlug).toLowerCase().trim();
    const matchedService = tokenServices.find((s) => s.slug === requestedSlug) ?? null;
    const logServiceId = matchedService?.id ?? tokenRecord.serviceId;

    // Check the token's allowlist (IPs, CIDR ranges, verified domains and wildcards)
    if (tokenRecord.allowedOrigins && tokenRecord.allowedOrigins.length > 0) {
      const signature = await verifyHttpSignature(request, rawBody);
      const bearerMismatch =
        signature.status === "valid" && !signature.serviceIds.includes(logServiceId)
          ? "Signed API key doesn't cover the service being validated"
          : null;
      if (signature.status === "invalid" || bearerMismatch) {
        const sigErrorCode = signature.status === "invalid" ? signature.code : "INVALID_SIGNATURE";
        const sigErrorMsg = signature.status === "invalid" ? signature.message : bearerMismatch;
        dataStore
          .recordTokenUsage(tokenRecord.id, logServiceId, 401, ip, userAgent, callerOrigin, headerReferer, sigErrorCode, sigErrorMsg)
          .catch((err) => console.warn("[Log Error]", err));
        return NextResponse.json(
          {
            valid: false,
            error: sigErrorCode,
            message: sigErrorMsg,
          },
          { status: signature.status === "invalid" ? signature.httpStatus : 401 }
        );
      }

      const signedDomain = signature.status === "valid" ? signature.domain : null;
      const { allowed } = await isCallerAllowed(trustedIp, tokenRecord.allowedOrigins, {
        claimedHosts,
        signedDomain,
      });
      if (!allowed) {
        const domainErrorMsg = signedDomain
          ? `Signed domain '${signedDomain}' is not on this API token's allowlist`
          : claimedHosts.length > 0
            ? `Caller '${claimedHosts[0]}' (IP '${trustedIp ?? "unknown"}') is not allowed for this API token. ` +
              "A hostname only counts if the request is signed for that domain (RFC 9421 Signature headers) or its DNS points to the calling IP."
            : trustedIp
              ? `Caller IP '${trustedIp}' is not allowed for this API token` +
                (hasDomainEntries(tokenRecord.allowedOrigins)
                  ? ". The allowlist has domain entries, but the request didn't identify its domain: " +
                    "sign it with RFC 9421 Signature headers (see /docs), or send Origin / X-Caller-Origin from a host whose DNS points at this IP."
                  : "")
              : "Caller IP could not be verified, so this API token's allowlist can't be satisfied";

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

    // Verify service match
    const service = matchedService;
    if (!service) {
      return NextResponse.json(
        {
          valid: false,
          error: "INVALID_TOKEN",
          message: `This API token is not entitled to access service '${serviceSlug}'`,
        },
        { status: 403 }
      );
    }

    const serviceStatus = deriveServiceStatus(service);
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
        rateLimitExceededMsg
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

    return NextResponse.json(
      {
        valid: true,
        serviceSlug: service.slug,
        services: grantedServices,
        tokenId: tokenRecord.id,
        tenantId: tokenRecord.userId,
        tokenName: tokenRecord.name,
        userId: tokenRecord.userId,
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
