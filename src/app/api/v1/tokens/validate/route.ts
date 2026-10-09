import { NextResponse } from "next/server";
import { dataStore } from "@/lib/data-store";
import { hashToken, isValidTokenFormat } from "@/lib/token";
import { checkRateLimit } from "@/lib/rate-limit";
import { resolveClientIp } from "@/lib/auth";
import { isCallerAllowed, resolveTrustedClientIp, claimedHostsFrom } from "@/lib/caller-allowlist";
import { deriveServiceStatus } from "@/lib/service-status";

export async function POST(request: Request) {
  const startTime = Date.now();
  const ip = resolveClientIp(request);
  const userAgent = request.headers.get("user-agent") || "unknown";
  const headerOrigin = request.headers.get("origin");
  const headerReferer = request.headers.get("referer");
  // Allowlists are checked against the connecting IP from our edge (the one value a caller
  // can't fake) and any hostname the caller claims, once DNS shows it resolves to that IP
  const trustedIp = resolveTrustedClientIp(request);
  const claimedHosts = claimedHostsFrom(request);

  try {
    const body = await request.json().catch(() => ({}));
    const { token, serviceSlug } = body;

    // Recorded for usage analytics only. These headers are caller-controlled, so they
    // never decide access.
    const callerOrigin = headerOrigin || headerReferer || null;

    if (!token || !serviceSlug) {
      return NextResponse.json(
        {
          valid: false,
          error: "Bad Request",
          message: "Both 'token' and 'serviceSlug' are required in request body",
        },
        { status: 400 }
      );
    }

    if (!isValidTokenFormat(token)) {
      return NextResponse.json(
        {
          valid: false,
          error: "Unauthorized",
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
          error: "Unauthorized",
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
          error: "Unauthorized",
          message: `API token is ${tokenRecord.status.toLowerCase()}`,
        },
        { status: 401 }
      );
    }

    // Check expiration
    if (tokenRecord.expiresAt && new Date(tokenRecord.expiresAt).getTime() < Date.now()) {
      return NextResponse.json(
        {
          valid: false,
          error: "Unauthorized",
          message: "API token has expired",
        },
        { status: 401 }
      );
    }

    // Check the token's allowlist (IPs, CIDR ranges, DNS-verified domains and wildcards)
    if (tokenRecord.allowedOrigins && tokenRecord.allowedOrigins.length > 0) {
      const { allowed } = await isCallerAllowed(trustedIp, tokenRecord.allowedOrigins, claimedHosts);
      if (!allowed) {
        dataStore
          .recordTokenUsage(
            tokenRecord.id,
            tokenRecord.serviceId,
            403,
            ip,
            userAgent,
            callerOrigin,
            headerReferer
          )
          .catch((err) => console.warn("[Log Error]", err));

        return NextResponse.json(
          {
            valid: false,
            error: "Forbidden",
            message: !trustedIp
              ? "Caller IP could not be verified, so this API token's allowlist can't be satisfied"
              : claimedHosts.length > 0
                ? `Caller '${claimedHosts[0]}' (IP '${trustedIp}') is not allowed for this API token. A hostname only counts if its DNS records point to the calling IP.`
                : `Caller IP '${trustedIp}' is not allowed for this API token`,
            allowedOrigins: tokenRecord.allowedOrigins,
          },
          { status: 403 }
        );
      }
    }

    // Verify service match
    const service = tokenRecord.service || (await dataStore.getServiceById(tokenRecord.serviceId));
    if (!service || service.slug !== serviceSlug.toLowerCase().trim()) {
      return NextResponse.json(
        {
          valid: false,
          error: "Forbidden",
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
        .recordTokenUsage(tokenRecord.id, service.id, 403, ip, userAgent, callerOrigin, headerReferer)
        .catch((err) => console.warn("[Log Error]", err));

      return NextResponse.json(
        { valid: false, error: "Forbidden", message: stageRejection },
        { status: 403 }
      );
    }
    const isTesting = serviceStatus === "TESTING";

    if (!service.isActive) {
      return NextResponse.json(
        {
          valid: false,
          error: "Forbidden",
          message: `Service '${service.name}' is currently inactive`,
        },
        { status: 403 }
      );
    }

    // Check Sliding-Window Rate Limit (respecting service rate limit with tier fallback)
    const effectiveRpm =
      service.rateLimitPerMinute ||
      (tokenRecord.user as any)?.tier?.rateLimitPerMinute ||
      60;

    const rateLimitKey = `srv:${service.slug}:tok:${tokenRecord.id}`;
    const rateLimit = await checkRateLimit(
      rateLimitKey,
      effectiveRpm,
      60
    );

    const headers = new Headers();
    headers.set("X-RateLimit-Limit", rateLimit.limit.toString());
    headers.set("X-RateLimit-Remaining", rateLimit.remaining.toString());
    headers.set("X-RateLimit-Reset", rateLimit.reset.toString());
    headers.set("X-Response-Time", `${Date.now() - startTime}ms`);
    if (isTesting) headers.set("X-Service-Stage", "testing");

    // Async record usage log without blocking response
    dataStore
      .recordTokenUsage(
        tokenRecord.id,
        service.id,
        rateLimit.allowed ? 200 : 429,
        ip,
        userAgent,
        callerOrigin,
        headerReferer
      )
      .catch((err) => console.warn("[Log Error]", err));

    if (!rateLimit.allowed) {
      headers.set("Retry-After", (rateLimit.retryAfter || 60).toString());
      return NextResponse.json(
        {
          valid: false,
          error: "Too Many Requests",
          message: `Rate limit of ${rateLimit.limit} req/min exceeded for service '${service.name}'`,
          rateLimit: {
            limit: rateLimit.limit,
            remaining: 0,
            reset: rateLimit.reset,
          },
        },
        { status: 429, headers }
      );
    }

    return NextResponse.json(
      {
        valid: true,
        serviceSlug: service.slug,
        tokenId: tokenRecord.id,
        tokenName: tokenRecord.name,
        userId: tokenRecord.userId,
        ...(isTesting ? { stage: "testing" } : {}),
        rateLimit: {
          limit: rateLimit.limit,
          remaining: rateLimit.remaining,
          reset: rateLimit.reset,
        },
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
