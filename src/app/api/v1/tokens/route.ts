import { NextResponse } from "next/server";
import { normalizeAllowlist } from "@/lib/caller-allowlist";
import { requireAuth } from "@/lib/auth";
import { dataStore } from "@/lib/data-store";
import { generateApiToken } from "@/lib/token";
import { isServiceVisibleTo } from "@/lib/service-status";
import { checkAdditionalServices } from "@/lib/token-services";

export async function GET(request: Request) {
  const auth = await requireAuth(request, "tokens:read");
  if (auth.response) {
    return auth.response;
  }

  try {
    const { searchParams } = new URL(request.url);
    const serviceId = searchParams.get("serviceId");
    const targetUserId = searchParams.get("userId");

    // Standard user can only view their own tokens
    const queryUserId =
      auth.user.role === "ADMIN" ? (targetUserId || undefined) : auth.user.id;

    let tokens = await dataStore.listTokens(queryUserId);
    if (serviceId) {
      tokens = tokens.filter((t) => t.serviceId === serviceId || (t.additionalServices ?? []).some((a) => a.serviceId === serviceId));
    }

    return NextResponse.json({
      success: true,
      tokens,
    });
  } catch (err) {
    console.error("[List Tokens Error]", err);
    return NextResponse.json(
      { error: "Internal Server Error", message: "Failed to list tokens" },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  const auth = await requireAuth(request, "tokens:write");
  if (auth.response) {
    return auth.response;
  }

  try {
    const body = await request.json();
    const { name, serviceId, expiresAt, allowedOrigins, additionalServiceIds } = body;

    if (!name || !serviceId) {
      return NextResponse.json(
        { error: "Bad Request", message: "Token name and serviceId are required" },
        { status: 400 }
      );
    }

    let expiryDate: Date | null = null;
    if (expiresAt) {
      expiryDate = new Date(expiresAt);
      const maxExpiry = Date.now() + 5 * 365 * 24 * 60 * 60 * 1000;
      if (Number.isNaN(expiryDate.getTime()) || expiryDate.getTime() <= Date.now()) {
        return NextResponse.json(
          { error: "Bad Request", message: "expiresAt must be a valid date in the future" },
          { status: 400 }
        );
      }
      if (expiryDate.getTime() > maxExpiry) {
        return NextResponse.json(
          { error: "Bad Request", message: "expiresAt cannot be more than 5 years from now" },
          { status: 400 }
        );
      }
    }

    const service = await dataStore.getServiceById(serviceId);
    if (!service || !isServiceVisibleTo(service, auth.user.role)) {
      return NextResponse.json(
        { error: "Not Found", message: "Service not found" },
        { status: 404 }
      );
    }

    // Load user details including tier
    const user = await dataStore.getUserById(auth.user.id);
    const userTier = (user as any)?.tier || (await dataStore.getDefaultTier());

    // Service exclusivity check: if exclusive, non-admin user must belong to a tier that includes this service
    if (auth.user.role !== "ADMIN" && service.isExclusiveTier) {
      const allowedServiceIds = new Set((userTier?.services || []).map((s: any) => s.id));
      const hasTierAccess = allowedServiceIds.has(service.id);
      if (!hasTierAccess) {
        return NextResponse.json(
          {
            error: "Forbidden",
            message: `Service '${service.name}' is exclusive to specific billing tiers (e.g. Turbo User). Please upgrade your tier to access this service.`,
          },
          { status: 403 }
        );
      }
    }

    // Role check: If regular USER, check if user is entitled to this service
    if (auth.user.role !== "ADMIN") {
      const entitled = await dataStore.hasEntitlement(auth.user.id, serviceId);
      if (!entitled) {
        return NextResponse.json(
          {
            error: "Forbidden",
            message: `You are not entitled to create tokens for '${service.name}'. Please contact an administrator or request access.`,
          },
          { status: 403 }
        );
      }
    }

    // API Token Limit Check: Each service can only have a certain amount of API keys per user
    const maxAllowedTokens = service.maxTokensPerUser || userTier?.maxTokensPerUser || 5;
    const activeTokenCount = await dataStore.countActiveTokens(auth.user.id, serviceId);

    if (activeTokenCount >= maxAllowedTokens) {
      return NextResponse.json(
        {
          error: "Quota Exceeded",
          message: `Maximum API token limit (${maxAllowedTokens}) reached for service '${service.name}'. Please revoke unused tokens or upgrade your service tier.`,
          activeCount: activeTokenCount,
          limit: maxAllowedTokens,
        },
        { status: 400 }
      );
    }

    // Further services this same token should cover (one set of credentials for several services)
    let extraServiceIds: string[] = [];
    if (additionalServiceIds !== undefined) {
      const extras = await checkAdditionalServices(additionalServiceIds, serviceId, auth.user);
      if (!extras.ok) {
        return NextResponse.json({ error: extras.error, message: extras.message }, { status: extras.status });
      }
      extraServiceIds = extras.serviceIds;
    }

    // Allowed callers: IPs, CIDR ranges, or domains (verified against the connecting IP)
    const allowlist = normalizeAllowlist(allowedOrigins);
    if (!allowlist.ok) {
      return NextResponse.json({ error: "Bad Request", message: allowlist.message }, { status: 400 });
    }
    const processedOrigins = allowlist.entries;

    // Generate cryptographic token
    const { rawToken, tokenHash, keyPrefix } = await generateApiToken();

    const createdToken = await dataStore.createToken({
      name: name.trim(),
      keyPrefix,
      tokenHash,
      userId: auth.user.id,
      serviceId,
      additionalServiceIds: extraServiceIds,
      allowedOrigins: processedOrigins,
      expiresAt: expiryDate,
    });

    return NextResponse.json(
      {
        success: true,
        message: "API Token generated successfully. Store the raw secret safely as it will never be displayed again.",
        token: createdToken,
        rawSecret: rawToken, // Single-reveal secret display
      },
      { status: 201 }
    );
  } catch (err) {
    console.error("[Create Token Error]", err);
    return NextResponse.json(
      { error: "Internal Server Error", message: "Failed to create API token" },
      { status: 500 }
    );
  }
}
