export function getOpenApiServers() {
  const isProduction = process.env.NODE_ENV === "production";
  if (isProduction) {
    const prodUrl =
      process.env.NEXT_PUBLIC_APP_URL?.replace(/\/+$/, "") ||
      process.env.APP_URL?.replace(/\/+$/, "") ||
      "https://auth.daywalker.dev";
    return [
      {
        url: prodUrl,
        description: "Production Server",
      },
    ];
  }
  return [
    {
      url: "http://localhost:3000",
      description: "Development Server",
    },
  ];
}

const SIGNATURE_HEADER_PARAMS = [
  {
    name: "X-Daywalker-Domain",
    in: "header",
    required: false,
    schema: { type: "string", example: "sonalyze.daywalker.dev" },
    description:
      "Domain this request is signed for. Its public key is fetched from https://<domain>/.well-known/daywalker-keys.json (a JWKS of Ed25519 keys).",
  },
  { name: "X-Daywalker-Key-Id", in: "header", required: false, schema: { type: "string" }, description: "Optional kid of the signing key." },
  {
    name: "X-Daywalker-Timestamp",
    in: "header",
    required: false,
    schema: { type: "string", example: "1791561807" },
    description: "Unix seconds; must be within 300 seconds of the server clock.",
  },
  {
    name: "X-Daywalker-Nonce",
    in: "header",
    required: false,
    schema: { type: "string" },
    description: "Random single-use value, 16–128 base64url characters.",
  },
  {
    name: "X-Daywalker-Signature",
    in: "header",
    required: false,
    schema: { type: "string" },
    description:
      "base64url Ed25519 signature over the lines `daywalker-v1`, the HTTP method, the URL path, the domain, the timestamp, the nonce, and the hex SHA-256 of the exact request body, joined with \\n.",
  },
];

const ALLOWLIST_DESCRIPTION =
  "Optional allowlist of callers. Each entry is an IP address (203.0.113.7), a CIDR range (198.51.100.0/24), a domain (api.myapp.com), or a wildcard domain (*.myapp.com, subdomains only). IP and CIDR entries are matched against the caller's real connecting IP as reported by the edge. Domain and wildcard entries need a proven hostname: either the request is signed for that domain (X-Daywalker-* headers, key published at https://<domain>/.well-known/daywalker-keys.json), which works wherever the caller is hosted, or the hostname in Origin / Referer / X-Caller-Origin has DNS records that include the connecting IP. Empty allows any caller.";

export const userOpenApiSpec = {
  openapi: "3.0.3",
  info: {
    title: "Service Authorization & Token API (Developer API Key Documentation)",
    version: "1.0.0",
    description:
      "Public developer API documentation for managing service API tokens, accessing entitled services, verifying token authorization, and inspecting personal usage metrics. (Note: Client Credentials and Administration APIs are restricted to Platform Administrators).",
    contact: {
      name: "Platform Support",
      email: "support@platform.local",
    },
  },
  get servers() {
    return getOpenApiServers();
  },
  components: {
    securitySchemes: {
      ApiKeyAuth: {
        type: "apiKey",
        in: "header",
        name: "x-api-token",
        description: "Your Service API token (`srv_live_...`) passed in headers for service consumption.",
      },
      BearerAuth: {
        type: "http",
        scheme: "bearer",
        bearerFormat: "JWT",
        description: "JWT access token for User developer dashboard and API operations.",
      },
    },
    schemas: {
      User: {
        type: "object",
        properties: {
          id: { type: "string", example: "cuid12345" },
          email: { type: "string", format: "email", example: "developer@company.com" },
          name: { type: "string", example: "Alex Developer" },
          role: { type: "string", enum: ["ADMIN", "USER"], example: "USER" },
          tierId: { type: "string", nullable: true, example: "tier_free" },
          tier: { $ref: "#/components/schemas/Tier" },
          createdAt: { type: "string", format: "date-time" },
        },
      },
      Tier: {
        type: "object",
        properties: {
          id: { type: "string", example: "tier_free" },
          name: { type: "string", example: "Free Tier" },
          slug: { type: "string", example: "free" },
          description: { type: "string", example: "Default tier with standard limits" },
          price: { type: "number", example: 0 },
          billingFrequency: { type: "string", enum: ["FREE", "MONTHLY", "YEARLY", "ONE_TIME"], example: "FREE" },
          rateLimitPerMinute: { type: "integer", example: 60 },
          rateLimitPerHour: { type: "integer", example: 1000 },
          maxTokensPerUser: { type: "integer", example: 5 },
          isDefault: { type: "boolean", example: true },
          createdAt: { type: "string", format: "date-time" },
        },
      },
      Service: {
        type: "object",
        properties: {
          id: { type: "string", example: "srv_abc123" },
          name: { type: "string", example: "Fast Geo IP API" },
          slug: { type: "string", example: "fast-geo-ip" },
          description: { type: "string", example: "High-speed IP geolocation provider" },
          rateLimitPerMinute: { type: "integer", example: 120 },
          rateLimitPerHour: { type: "integer", example: 3000 },
          maxTokensPerUser: { type: "integer", example: 5 },
          isExclusiveTier: { type: "boolean", example: false },
          isActive: { type: "boolean", example: true },
          status: {
            type: "string",
            enum: ["ACTIVE", "INACTIVE", "ARCHIVED", "DRAFT", "TESTING"],
            description: "DRAFT and TESTING services are only visible to administrators.",
            example: "ACTIVE",
          },
          stage: { type: "string", enum: ["DRAFT", "TESTING", "LIVE"], example: "LIVE" },
          createdAt: { type: "string", format: "date-time" },
        },
      },
      ApiToken: {
        type: "object",
        properties: {
          id: { type: "string", example: "tok_12345" },
          name: { type: "string", example: "Production Geo Backend" },
          keyPrefix: { type: "string", example: "srv_live_demo1111..." },
          serviceId: { type: "string", example: "srv_abc123" },
          userId: { type: "string", example: "usr_abc123" },
          allowedOrigins: {
            type: "array",
            items: { type: "string" },
            description: ALLOWLIST_DESCRIPTION,
            example: ["api.myapp.com", "*.myapp.com", "203.0.113.7"],
          },
          status: { type: "string", enum: ["ACTIVE", "REVOKED", "EXPIRED"], example: "ACTIVE" },
          expiresAt: { type: "string", format: "date-time", nullable: true },
          lastUsedAt: { type: "string", format: "date-time", nullable: true },
          createdAt: { type: "string", format: "date-time" },
        },
      },
      TokenValidateRequest: {
        type: "object",
        required: ["token", "serviceSlug"],
        properties: {
          token: {
            type: "string",
            description: "The raw API token provided by the client application (srv_live_...)",
            example: "srv_live_demo111111111111111111111111111111111111111111111111111111111111",
          },
          serviceSlug: {
            type: "string",
            description: "Unique slug identifier of the target service (e.g. fast-geo-ip)",
            example: "fast-geo-ip",
          },
        },
      },
      TokenValidateResponse: {
        type: "object",
        properties: {
          valid: { type: "boolean", example: true },
          serviceSlug: { type: "string", example: "fast-geo-ip" },
          tokenId: { type: "string", example: "tok_12345" },
          tokenName: { type: "string", example: "Production Geo Backend" },
          userId: { type: "string", example: "usr_abc123" },
          rateLimit: {
            type: "object",
            description: "Per-minute window",
            properties: {
              limit: { type: "integer", example: 120 },
              remaining: { type: "integer", example: 119 },
              reset: { type: "integer", example: 1775000000, description: "Unix seconds when remaining next increases" },
            },
          },
          rateLimitHourly: {
            type: "object",
            description: "Per-hour window",
            properties: {
              limit: { type: "integer", example: 1000 },
              remaining: { type: "integer", example: 999 },
              reset: { type: "integer", example: 1775003540, description: "Unix seconds when remaining next increases" },
            },
          },
        },
      },
      UserAnalytics: {
        type: "object",
        properties: {
          period: { type: "string", example: "7d" },
          summary: {
            type: "object",
            properties: {
              totalCalls: { type: "integer", example: 1250 },
              successfulCalls: { type: "integer", example: 1240 },
              rateLimitedCalls: { type: "integer", example: 5 },
              errorCalls: { type: "integer", example: 5 },
              activeTokensCount: { type: "integer", example: 3 },
            },
          },
          limitComparison: {
            type: "object",
            properties: {
              effectiveLimitPerMinute: { type: "integer", example: 60 },
              averageRequestsPerMinute: { type: "number", example: 12.4 },
              utilizationPercentage: { type: "number", example: 20.6 },
              throttleRatePercentage: { type: "number", example: 0.4 },
              isThrottled: { type: "boolean", example: false },
            },
          },
        },
      },
      ErrorResponse: {
        type: "object",
        properties: {
          error: { type: "string", example: "Unauthorized" },
          message: { type: "string", example: "Invalid or revoked token" },
        },
      },
    },
  },
  paths: {
    "/api/v1/tokens/validate": {
      post: {
        tags: ["Token Validation"],
        summary: "Validate an incoming service API token (Downstream NPM Packages / Microservices)",
        description:
          "High-performance validation endpoint. Checks token authenticity, active status, expiration, per-service entitlement boundaries, and Valkey sliding-window rate limiting. If the token has an allowlist, the caller must match it, using headers only (never body fields). The caller's real connecting IP (as reported by the edge) is checked against IP and CIDR entries. Domain and wildcard entries match a proven hostname: sign the request for your domain with the X-Daywalker-* headers (works from any host, CDN, or serverless platform), or send your hostname in Origin / Referer / X-Caller-Origin when its DNS records point at the IP you connect from. An invalid signature is rejected with 403.",
        parameters: SIGNATURE_HEADER_PARAMS,
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/TokenValidateRequest" },
            },
          },
        },
        responses: {
          "200": {
            description: "Token is valid and rate limit permit granted",
            content: { "application/json": { schema: { $ref: "#/components/schemas/TokenValidateResponse" } } },
          },
          "400": {
            description: "Bad Request (Missing token or serviceSlug)",
            content: { "application/json": { schema: { $ref: "#/components/schemas/ErrorResponse" } } },
          },
          "401": {
            description: "Unauthorized (Invalid, revoked, or expired token)",
            content: { "application/json": { schema: { $ref: "#/components/schemas/ErrorResponse" } } },
          },
          "403": {
            description:
              "Forbidden (origin not whitelisted, service slug mismatch, service in DRAFT, or service in TESTING and the token isn't owned by an administrator). Successful validations against a TESTING service include `stage: \"testing\"` and an `X-Service-Stage: testing` header.",
            content: { "application/json": { schema: { $ref: "#/components/schemas/ErrorResponse" } } },
          },
          "429": {
            description:
              "Per-minute or per-hour limit exceeded. Retry-After gives the seconds until the blocking window has room; refused requests don't count toward either window.",
            content: { "application/json": { schema: { $ref: "#/components/schemas/ErrorResponse" } } },
          },
        },
      },
    },
    "/api/v1/tokens": {
      get: {
        tags: ["Token Management"],
        summary: "List API tokens owned by the current user",
        security: [{ BearerAuth: [] }, { ApiKeyAuth: [] }],
        parameters: [
          { name: "serviceId", in: "query", schema: { type: "string" }, description: "Filter by Service ID" },
        ],
        responses: {
          "200": {
            description: "List of user's active/revoked API tokens",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    success: { type: "boolean" },
                    tokens: { type: "array", items: { $ref: "#/components/schemas/ApiToken" } },
                  },
                },
              },
            },
          },
        },
      },
      post: {
        tags: ["Token Management"],
        summary: "Generate a new named API token for an entitled service",
        description:
          "Creates a new cryptographically secure API token (`srv_live_...`). Returns the raw secret ONLY ONCE in the response. Enforces per-service API key quota and tier exclusivity.",
        security: [{ BearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["name", "serviceId"],
                properties: {
                  name: { type: "string", example: "Production Backend" },
                  serviceId: { type: "string", example: "srv_abc123" },
                  allowedOrigins: {
                    type: "array",
                    items: { type: "string" },
                    description: ALLOWLIST_DESCRIPTION,
                    example: ["api.myapp.com", "*.myapp.com", "203.0.113.7"],
                  },
                  expiresAt: { type: "string", format: "date-time", nullable: true },
                },
              },
            },
          },
        },
        responses: {
          "201": {
            description: "Token created successfully (Raw secret returned once)",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    success: { type: "boolean", example: true },
                    rawSecret: { type: "string", example: "srv_live_9b83f0c3a284e912..." },
                    token: { $ref: "#/components/schemas/ApiToken" },
                  },
                },
              },
            },
          },
          "400": { description: "Quota exceeded or invalid payload" },
          "403": { description: "User not entitled to this service or tier restriction" },
        },
      },
    },
    "/api/v1/tokens/{id}": {
      get: {
        tags: ["Token Management"],
        summary: "Get API token details",
        security: [{ BearerAuth: [] }],
        parameters: [
          { name: "id", in: "path", required: true, schema: { type: "string" } },
        ],
        responses: {
          "200": { description: "API token details" },
          "404": { description: "Token not found" },
        },
      },
      patch: {
        tags: ["Token Management"],
        summary: "Update API token name and whitelisted domains/IPs",
        security: [{ BearerAuth: [] }],
        parameters: [
          { name: "id", in: "path", required: true, schema: { type: "string" } },
        ],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  name: { type: "string", example: "Production Worker Updated" },
                  allowedOrigins: {
                    type: "array",
                    items: { type: "string" },
                    description: ALLOWLIST_DESCRIPTION,
                    example: ["api.myapp.com", "*.myapp.com", "203.0.113.7"],
                  },
                },
              },
            },
          },
        },
        responses: {
          "200": { description: "API token updated successfully" },
          "400": { description: "Invalid payload or inactive token" },
          "404": { description: "Token not found" },
        },
      },
      delete: {
        tags: ["Token Management"],
        summary: "Revoke an API token",
        security: [{ BearerAuth: [] }],
        parameters: [
          { name: "id", in: "path", required: true, schema: { type: "string" } },
        ],
        responses: {
          "200": { description: "Token revoked successfully" },
          "404": { description: "Token not found" },
        },
      },
    },
    "/api/v1/services": {
      get: {
        tags: ["Service Catalog"],
        summary: "List available registered services and rate limits",
        security: [{ BearerAuth: [] }, { ApiKeyAuth: [] }],
        responses: {
          "200": {
            description: "List of services",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    services: { type: "array", items: { $ref: "#/components/schemas/Service" } },
                  },
                },
              },
            },
          },
        },
      },
    },
    "/api/v1/auth/me": {
      get: {
        tags: ["Authentication"],
        summary: "Retrieve current user profile and billing tier",
        security: [{ BearerAuth: [] }, { ApiKeyAuth: [] }],
        responses: {
          "200": {
            description: "Current user profile",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    user: { $ref: "#/components/schemas/User" },
                  },
                },
              },
            },
          },
        },
      },
    },
    "/api/v1/user/analytics": {
      get: {
        tags: ["User Analytics"],
        summary: "Retrieve user's API usage analytics, rate limit headroom, and top caller origins",
        description:
          "Returns comprehensive usage metrics for all services or a specific selected service, calculating requests vs configured limits, top whitelisted caller addresses, token activity, and time-series trends.",
        security: [{ BearerAuth: [] }, { ApiKeyAuth: [] }],
        parameters: [
          { name: "serviceId", in: "query", schema: { type: "string" }, description: "Filter by Service ID or 'all'" },
          { name: "period", in: "query", schema: { type: "string", enum: ["24h", "7d", "30d", "all"], default: "7d" } },
        ],
        responses: {
          "200": {
            description: "User analytics and limit comparisons",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    success: { type: "boolean", example: true },
                    analytics: { $ref: "#/components/schemas/UserAnalytics" },
                  },
                },
              },
            },
          },
        },
      },
    },
  },
};

export const adminOpenApiSpec = {
  openapi: "3.0.3",
  info: {
    title: "Service Authorization & Token Validation Platform API (Admin & Complete Spec)",
    version: "1.0.0",
    description:
      "Enterprise authorization, API token issuance, client credentials management, rate limiting, and analytics platform for downstream utilities, microservices, and premium npm packages.",
    contact: {
      name: "Platform Support",
      email: "support@platform.local",
    },
  },
  get servers() {
    return getOpenApiServers();
  },
  components: {
    securitySchemes: {
      BearerAuth: {
        type: "http",
        scheme: "bearer",
        bearerFormat: "JWT",
        description: "JWT access token for User and Admin dashboard/API operations.",
      },
      ClientIdAuth: {
        type: "apiKey",
        in: "header",
        name: "x-client-id",
        description: "Client ID (`client_live_...`) for programmatic client authentication.",
      },
      ClientSecretAuth: {
        type: "apiKey",
        in: "header",
        name: "x-client-secret",
        description: "Client Secret (`sec_live_...`) paired with x-client-id for programmatic API access.",
      },
      BasicClientAuth: {
        type: "http",
        scheme: "basic",
        description: "HTTP Basic authentication using base64(clientId:clientSecret).",
      },
      ApiTokenAuth: {
        type: "apiKey",
        in: "header",
        name: "x-api-token",
        description: "Service API token (`srv_live_...`) passed in headers for service consumption.",
      },
    },
    schemas: {
      User: {
        type: "object",
        properties: {
          id: { type: "string", example: "cuid12345" },
          email: { type: "string", format: "email", example: "developer@company.com" },
          name: { type: "string", example: "Alex Developer" },
          role: { type: "string", enum: ["ADMIN", "USER"], example: "USER" },
          tierId: { type: "string", nullable: true, example: "tier_free" },
          tier: { $ref: "#/components/schemas/Tier" },
          createdAt: { type: "string", format: "date-time" },
        },
      },
      Tier: {
        type: "object",
        properties: {
          id: { type: "string", example: "tier_free" },
          name: { type: "string", example: "Free Tier" },
          slug: { type: "string", example: "free" },
          description: { type: "string", example: "Default tier with standard limits" },
          price: { type: "number", example: 0 },
          billingFrequency: { type: "string", enum: ["FREE", "MONTHLY", "YEARLY", "ONE_TIME"], example: "FREE" },
          rateLimitPerMinute: { type: "integer", example: 60 },
          rateLimitPerHour: { type: "integer", example: 1000 },
          maxTokensPerUser: { type: "integer", example: 5 },
          isDefault: { type: "boolean", example: true },
          createdAt: { type: "string", format: "date-time" },
        },
      },
      Service: {
        type: "object",
        properties: {
          id: { type: "string", example: "srv_abc123" },
          name: { type: "string", example: "Fast Geo IP API" },
          slug: { type: "string", example: "fast-geo-ip" },
          description: { type: "string", example: "High-speed IP geolocation provider" },
          rateLimitPerMinute: { type: "integer", example: 120 },
          rateLimitPerHour: { type: "integer", example: 3000 },
          maxTokensPerUser: { type: "integer", example: 5 },
          isExclusiveTier: { type: "boolean", example: false },
          isActive: { type: "boolean", example: true },
          status: {
            type: "string",
            enum: ["ACTIVE", "INACTIVE", "ARCHIVED", "DRAFT", "TESTING"],
            description: "DRAFT and TESTING services are only visible to administrators.",
            example: "ACTIVE",
          },
          stage: { type: "string", enum: ["DRAFT", "TESTING", "LIVE"], example: "LIVE" },
          createdAt: { type: "string", format: "date-time" },
        },
      },
      ApiToken: {
        type: "object",
        properties: {
          id: { type: "string", example: "tok_12345" },
          name: { type: "string", example: "Production Geo Backend" },
          keyPrefix: { type: "string", example: "srv_live_demo1111..." },
          serviceId: { type: "string", example: "srv_abc123" },
          userId: { type: "string", example: "usr_abc123" },
          allowedOrigins: {
            type: "array",
            items: { type: "string" },
            description: ALLOWLIST_DESCRIPTION,
            example: ["api.myapp.com", "*.myapp.com", "203.0.113.7"],
          },
          status: { type: "string", enum: ["ACTIVE", "REVOKED", "EXPIRED"], example: "ACTIVE" },
          expiresAt: { type: "string", format: "date-time", nullable: true },
          lastUsedAt: { type: "string", format: "date-time", nullable: true },
          createdAt: { type: "string", format: "date-time" },
        },
      },
      ClientCredential: {
        type: "object",
        properties: {
          id: { type: "string", example: "cred_12345" },
          name: { type: "string", example: "CI/CD Provisioning Client" },
          description: { type: "string", example: "Used by GitHub Actions" },
          clientId: { type: "string", example: "client_live_9b83f0c3..." },
          scopes: { type: "array", items: { type: "string" }, example: ["services:read", "tokens:write"] },
          allowedOrigins: { type: "array", items: { type: "string" }, example: ["https://ci.mycompany.com"] },
          status: { type: "string", enum: ["ACTIVE", "REVOKED", "EXPIRED"], example: "ACTIVE" },
          expiresAt: { type: "string", format: "date-time", nullable: true },
          lastUsedAt: { type: "string", format: "date-time", nullable: true },
          createdAt: { type: "string", format: "date-time" },
        },
      },
      TokenValidateRequest: {
        type: "object",
        required: ["token", "serviceSlug"],
        properties: {
          token: {
            type: "string",
            description: "The raw API token provided by the client application (srv_live_...)",
            example: "srv_live_demo111111111111111111111111111111111111111111111111111111111111",
          },
          serviceSlug: {
            type: "string",
            description: "Unique slug identifier of the target service (e.g. fast-geo-ip)",
            example: "fast-geo-ip",
          },
        },
      },
      TokenValidateResponse: {
        type: "object",
        properties: {
          valid: { type: "boolean", example: true },
          serviceSlug: { type: "string", example: "fast-geo-ip" },
          tokenId: { type: "string", example: "tok_12345" },
          tokenName: { type: "string", example: "Production Geo Backend" },
          userId: { type: "string", example: "usr_abc123" },
          rateLimit: {
            type: "object",
            description: "Per-minute window",
            properties: {
              limit: { type: "integer", example: 120 },
              remaining: { type: "integer", example: 119 },
              reset: { type: "integer", example: 1775000000, description: "Unix seconds when remaining next increases" },
            },
          },
          rateLimitHourly: {
            type: "object",
            description: "Per-hour window",
            properties: {
              limit: { type: "integer", example: 1000 },
              remaining: { type: "integer", example: 999 },
              reset: { type: "integer", example: 1775003540, description: "Unix seconds when remaining next increases" },
            },
          },
        },
      },
      ErrorResponse: {
        type: "object",
        properties: {
          error: { type: "string", example: "Unauthorized" },
          message: { type: "string", example: "Invalid or revoked token" },
        },
      },
    },
  },
  paths: {
    "/api/v1/auth/login": {
      post: {
        tags: ["Authentication"],
        summary: "Authenticate user and receive session token",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["email", "password"],
                properties: {
                  email: { type: "string", format: "email", example: "you@example.com" },
                  password: { type: "string", format: "password" },
                },
              },
            },
          },
        },
        responses: {
          "200": {
            description: "Successfully authenticated",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    success: { type: "boolean", example: true },
                    token: { type: "string" },
                    user: { $ref: "#/components/schemas/User" },
                  },
                },
              },
            },
          },
          "401": {
            description: "Invalid credentials",
            content: { "application/json": { schema: { $ref: "#/components/schemas/ErrorResponse" } } },
          },
        },
      },
    },
    "/api/v1/auth/login/mfa": {
      post: {
        tags: ["Authentication"],
        summary: "Complete sign-in with a TOTP, SMS, or recovery code",
        description:
          "Called when /auth/login returns `mfaRequired: true` (with `mfaMethods`, e.g. `[\"totp\", \"sms\"]`). The `mfaToken` is valid for 5 minutes. For SMS, first request a code from /auth/login/mfa/sms. Recovery codes work with either method.",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["mfaToken", "code"],
                properties: {
                  mfaToken: { type: "string" },
                  code: { type: "string", example: "123456" },
                  method: { type: "string", enum: ["totp", "sms"], description: "Defaults to totp when enabled" },
                },
              },
            },
          },
        },
        responses: {
          "200": { description: "Signed in" },
          "401": { description: "Invalid or expired code" },
          "502": { description: "SMS provider unavailable (use a recovery code)" },
        },
      },
    },
    "/api/v1/auth/login/mfa/sms": {
      post: {
        tags: ["Authentication"],
        summary: "Text a sign-in code to the enrolled phone",
        description: "Rate-limited to 3 codes per 10 minutes per account.",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { type: "object", required: ["mfaToken"], properties: { mfaToken: { type: "string" } } },
            },
          },
        },
        responses: {
          "200": { description: "Code sent (`maskedPhone` in body)" },
          "400": { description: "SMS two-factor not enabled" },
          "429": { description: "Too many codes requested" },
        },
      },
    },
    "/api/v1/auth/signup": {
      get: {
        tags: ["Authentication"],
        summary: "Whether public signup is enabled (and whether a signup-link service is usable)",
        parameters: [
          {
            name: "service",
            in: "query",
            schema: { type: "string" },
            description: "Service slug from a service-specific signup link",
          },
        ],
        responses: {
          "200": {
            description:
              "`{ enabled }`. With `service`: also `service: { name, slug, description }` when a new account can be granted it, or `service: null` plus `serviceError`.",
          },
        },
      },
      post: {
        tags: ["Authentication"],
        summary: "Create an account (requires email verification)",
        description:
          "Creates a USER on the default tier and emails a verification link. The account can't sign in until verified. Always returns the same response, whether or not the email is already registered. With `serviceSlug`, a newly created account is also entitled to that service (existing accounts are not). The service must be active and, if tier-exclusive, included in the default tier.",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["name", "email", "password"],
                properties: {
                  name: { type: "string", maxLength: 100 },
                  email: { type: "string", format: "email" },
                  password: { type: "string", format: "password", minLength: 12 },
                  serviceSlug: { type: "string", description: "Service to grant the new account" },
                },
              },
            },
          },
        },
        responses: {
          "200": { description: "Request accepted (check inbox)" },
          "400": { description: "Validation failed, or the service can't be granted to a new account" },
          "403": { description: "Signup is disabled" },
          "429": { description: "Too many signup attempts" },
        },
      },
    },
    "/api/v1/auth/verify-email": {
      post: {
        tags: ["Authentication"],
        summary: "Confirm an email address from the emailed link",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { type: "object", required: ["token"], properties: { token: { type: "string" } } },
            },
          },
        },
        responses: { "200": { description: "Email verified" }, "400": { description: "Invalid, used, or expired link" } },
      },
    },
    "/api/v1/auth/verify-email/resend": {
      post: {
        tags: ["Authentication"],
        summary: "Re-send the email verification link",
        description: "Always returns the same response, whether or not the account exists or is verified.",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { type: "object", required: ["email"], properties: { email: { type: "string", format: "email" } } },
            },
          },
        },
        responses: { "200": { description: "Request accepted" } },
      },
    },
    "/api/v1/auth/logout": {
      post: {
        tags: ["Authentication"],
        summary: "Sign out (optionally from all devices)",
        requestBody: {
          content: { "application/json": { schema: { type: "object", properties: { all: { type: "boolean" } } } } },
        },
        responses: { "200": { description: "Signed out" } },
      },
    },
    "/api/v1/auth/password": {
      post: {
        tags: ["Authentication"],
        summary: "Change own password (signs out other sessions)",
        security: [{ BearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["currentPassword", "newPassword"],
                properties: {
                  currentPassword: { type: "string", format: "password" },
                  newPassword: { type: "string", format: "password", minLength: 12 },
                },
              },
            },
          },
        },
        responses: { "200": { description: "Password updated" }, "400": { description: "Validation failed" } },
      },
    },
    "/api/v1/auth/password/forgot": {
      post: {
        tags: ["Authentication"],
        summary: "Email a password reset link",
        description: "Always returns the same response, whether or not the account exists.",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { type: "object", required: ["email"], properties: { email: { type: "string", format: "email" } } },
            },
          },
        },
        responses: { "200": { description: "Request accepted" } },
      },
    },
    "/api/v1/auth/password/reset": {
      post: {
        tags: ["Authentication"],
        summary: "Set a new password from an emailed reset or invite link",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["token", "newPassword"],
                properties: { token: { type: "string" }, newPassword: { type: "string", format: "password" } },
              },
            },
          },
        },
        responses: { "200": { description: "Password set" }, "400": { description: "Invalid/expired link or weak password" } },
      },
    },
    "/api/v1/auth/mfa": {
      get: {
        tags: ["Authentication"],
        summary: "Two-factor status",
        security: [{ BearerAuth: [] }],
        responses: { "200": { description: "Status" } },
      },
      post: {
        tags: ["Authentication"],
        summary: "Manage two-factor authentication",
        description: "Actions: `setup`, `enable` {code}, `disable` {password, code}, `regenerate` {password, code}.",
        security: [{ BearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["action"],
                properties: {
                  action: { type: "string", enum: ["setup", "enable", "disable", "regenerate"] },
                  code: { type: "string" },
                  password: { type: "string", format: "password" },
                },
              },
            },
          },
        },
        responses: { "200": { description: "OK" }, "400": { description: "Invalid code or password" } },
      },
    },
    "/api/v1/auth/mfa/sms": {
      post: {
        tags: ["Authentication"],
        summary: "Manage SMS two-factor (Twilio Verify)",
        description:
          "Actions: `start` {phoneNumber}, `enable` {code}, `send`, `disable` {password, code}, `regenerate` {password, code}. Recovery codes are shared with the authenticator-app method.",
        security: [{ BearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["action"],
                properties: {
                  action: { type: "string", enum: ["start", "enable", "send", "disable", "regenerate"] },
                  phoneNumber: { type: "string", example: "+15550109999", description: "E.164 format" },
                  code: { type: "string" },
                  password: { type: "string", format: "password" },
                },
              },
            },
          },
        },
        responses: {
          "200": { description: "OK" },
          "400": { description: "Invalid number, code, or password" },
          "429": { description: "Too many codes requested" },
          "503": { description: "SMS two-factor isn't configured" },
        },
      },
    },
    "/api/v1/auth/me": {
      get: {
        tags: ["Authentication"],
        summary: "Retrieve current authenticated user profile",
        security: [{ BearerAuth: [] }],
        responses: {
          "200": {
            description: "Current user profile",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    user: { $ref: "#/components/schemas/User" },
                  },
                },
              },
            },
          },
        },
      },
    },
    "/api/v1/user/analytics": {
      get: {
        tags: ["Analytics"],
        summary: "Retrieve user's API usage analytics and rate limit comparison",
        security: [{ BearerAuth: [] }],
        parameters: [
          { name: "serviceId", in: "query", schema: { type: "string" } },
          { name: "period", in: "query", schema: { type: "string", enum: ["24h", "7d", "30d", "all"], default: "7d" } },
          { name: "userId", in: "query", schema: { type: "string" }, description: "Admin can inspect specific user's analytics" },
        ],
        responses: {
          "200": { description: "User analytics and limit comparison" },
        },
      },
    },
    "/api/v1/services": {
      get: {
        tags: ["Services"],
        summary: "List all registered services",
        security: [{ BearerAuth: [] }, { ClientIdAuth: [], ClientSecretAuth: [] }],
        responses: {
          "200": {
            description: "List of services",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    services: { type: "array", items: { $ref: "#/components/schemas/Service" } },
                  },
                },
              },
            },
          },
        },
      },
      post: {
        tags: ["Services"],
        summary: "Register a new service (Admin only)",
        security: [{ BearerAuth: [] }, { ClientIdAuth: [], ClientSecretAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["name", "slug"],
                properties: {
                  name: { type: "string", example: "Fast Geo IP API" },
                  slug: { type: "string", example: "fast-geo-ip" },
                  description: { type: "string", example: "High-speed IP geolocation provider" },
                  rateLimitPerMinute: { type: "integer", default: 60 },
                  rateLimitPerHour: { type: "integer", default: 1000 },
                  maxTokensPerUser: { type: "integer", default: 5 },
                  isExclusiveTier: { type: "boolean", default: false },
                },
              },
            },
          },
        },
        responses: {
          "201": { description: "Service registered successfully" },
          "403": { description: "Forbidden - Admin required" },
        },
      },
    },
    "/api/v1/services/{id}": {
      patch: {
        tags: ["Services"],
        summary: "Update service details or rate limits (Admin only)",
        security: [{ BearerAuth: [] }, { ClientIdAuth: [], ClientSecretAuth: [] }],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
        responses: { "200": { description: "Service updated" } },
      },
      delete: {
        tags: ["Services"],
        summary: "Deactivate a service (Admin only)",
        security: [{ BearerAuth: [] }, { ClientIdAuth: [], ClientSecretAuth: [] }],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
        responses: { "200": { description: "Service deactivated" } },
      },
    },
    "/api/v1/entitlements": {
      post: {
        tags: ["Entitlements"],
        summary: "Grant service access to a user (Admin only)",
        security: [{ BearerAuth: [] }, { ClientIdAuth: [], ClientSecretAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["userId", "serviceId"],
                properties: {
                  userId: { type: "string" },
                  serviceId: { type: "string" },
                },
              },
            },
          },
        },
        responses: { "201": { description: "Entitlement granted" } },
      },
      delete: {
        tags: ["Entitlements"],
        summary: "Revoke service access from a user (Admin only)",
        security: [{ BearerAuth: [] }, { ClientIdAuth: [], ClientSecretAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["userId", "serviceId"],
                properties: {
                  userId: { type: "string" },
                  serviceId: { type: "string" },
                },
              },
            },
          },
        },
        responses: { "200": { description: "Entitlement revoked" } },
      },
    },
    "/api/v1/tokens": {
      get: {
        tags: ["Tokens"],
        summary: "List API tokens",
        security: [{ BearerAuth: [] }, { ClientIdAuth: [], ClientSecretAuth: [] }],
        responses: { "200": { description: "List of API tokens" } },
      },
      post: {
        tags: ["Tokens"],
        summary: "Create a named API token for an entitled service",
        security: [{ BearerAuth: [] }, { ClientIdAuth: [], ClientSecretAuth: [] }],
        responses: { "201": { description: "Token created with single-reveal secret" } },
      },
    },
    "/api/v1/tokens/{id}": {
      get: {
        tags: ["Tokens"],
        summary: "Get API token details",
        security: [{ BearerAuth: [] }, { ClientIdAuth: [], ClientSecretAuth: [] }],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
        responses: { "200": { description: "API token details" }, "404": { description: "Token not found" } },
      },
      patch: {
        tags: ["Tokens"],
        summary: "Update an API token (name, whitelisted origins/IPs)",
        security: [{ BearerAuth: [] }, { ClientIdAuth: [], ClientSecretAuth: [] }],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  name: { type: "string" },
                  allowedOrigins: { type: "array", items: { type: "string" }, description: ALLOWLIST_DESCRIPTION },
                },
              },
            },
          },
        },
        responses: { "200": { description: "Token updated" }, "404": { description: "Token not found" } },
      },
      delete: {
        tags: ["Tokens"],
        summary: "Revoke an API token",
        security: [{ BearerAuth: [] }, { ClientIdAuth: [], ClientSecretAuth: [] }],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
        responses: { "200": { description: "Token revoked" } },
      },
    },
    "/api/v1/tokens/validate": {
      post: {
        tags: ["Tokens"],
        summary: "Validate incoming API token against service",
        description:
          "If the token has an allowlist, the caller must match it, using headers only (never body fields). The caller's real connecting IP (as reported by the edge) is checked against IP and CIDR entries. Domain and wildcard entries match a proven hostname: sign the request for your domain with the X-Daywalker-* headers (works from any host, CDN, or serverless platform), or send your hostname in Origin / Referer / X-Caller-Origin when its DNS records point at the IP you connect from. An invalid signature is rejected with 403.",
        parameters: SIGNATURE_HEADER_PARAMS,
        requestBody: {
          required: true,
          content: {
            "application/json": { schema: { $ref: "#/components/schemas/TokenValidateRequest" } },
          },
        },
        responses: {
          "200": { description: "Token valid (TESTING services add `stage: \"testing\"` and an `X-Service-Stage` header)" },
          "401": { description: "Unauthorized" },
          "403": { description: "Forbidden (includes DRAFT services, and TESTING services for non-admin tokens)" },
          "429": { description: "Per-minute or per-hour limit exceeded (see Retry-After)" },
        },
      },
    },
    "/api/v1/tiers": {
      get: {
        tags: ["Tiers"],
        summary: "List all billing tiers",
        security: [{ BearerAuth: [] }, { ClientIdAuth: [], ClientSecretAuth: [] }],
        responses: { "200": { description: "List of tiers" } },
      },
      post: {
        tags: ["Tiers"],
        summary: "Create a new billing tier (Admin only)",
        security: [{ BearerAuth: [] }, { ClientIdAuth: [], ClientSecretAuth: [] }],
        responses: { "201": { description: "Tier created" } },
      },
    },
    "/api/v1/tiers/{id}": {
      get: {
        tags: ["Tiers"],
        summary: "Get tier details",
        security: [{ BearerAuth: [] }, { ClientIdAuth: [], ClientSecretAuth: [] }],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
        responses: { "200": { description: "Tier details" } },
      },
      patch: {
        tags: ["Tiers"],
        summary: "Update tier (Admin only)",
        security: [{ BearerAuth: [] }, { ClientIdAuth: [], ClientSecretAuth: [] }],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
        responses: { "200": { description: "Tier updated" } },
      },
      delete: {
        tags: ["Tiers"],
        summary: "Delete tier (Admin only)",
        security: [{ BearerAuth: [] }, { ClientIdAuth: [], ClientSecretAuth: [] }],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
        responses: { "200": { description: "Tier deleted" } },
      },
    },
    "/api/v1/tiers/bulk": {
      post: {
        tags: ["Tiers"],
        summary: "Bulk update service tier assignments (Admin only)",
        security: [{ BearerAuth: [] }, { ClientIdAuth: [], ClientSecretAuth: [] }],
        responses: { "200": { description: "Bulk update applied" } },
      },
    },
    "/api/v1/admin/users": {
      get: {
        tags: ["Admin Users"],
        summary: "List users (Admin only)",
        security: [{ BearerAuth: [] }, { ClientIdAuth: [], ClientSecretAuth: [] }],
        responses: { "200": { description: "List of users" } },
      },
      post: {
        tags: ["Admin Users"],
        summary: "Create new user with assigned role and tier (Admin only)",
        security: [{ BearerAuth: [] }, { ClientIdAuth: [], ClientSecretAuth: [] }],
        responses: { "201": { description: "User created" } },
      },
    },
    "/api/v1/admin/users/{id}": {
      get: {
        tags: ["Admin Users"],
        summary: "Get user details (Admin only)",
        security: [{ BearerAuth: [] }, { ClientIdAuth: [], ClientSecretAuth: [] }],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
        responses: { "200": { description: "User details" } },
      },
      patch: {
        tags: ["Admin Users"],
        summary: "Update user role, tier, and status (Admin only)",
        security: [{ BearerAuth: [] }, { ClientIdAuth: [], ClientSecretAuth: [] }],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
        responses: { "200": { description: "User updated" } },
      },
      post: {
        tags: ["Admin Users"],
        summary: "Email verification actions (Admin only)",
        security: [{ BearerAuth: [] }, { ClientIdAuth: [], ClientSecretAuth: [] }],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["action"],
                properties: { action: { type: "string", enum: ["resend_verification", "mark_verified"] } },
              },
            },
          },
        },
        responses: { "200": { description: "Done" }, "502": { description: "Email could not be sent" } },
      },
    },
    "/api/v1/admin/credentials": {
      get: {
        tags: ["Credentials"],
        summary: "List client credentials (Admin only)",
        security: [{ BearerAuth: [] }, { ClientIdAuth: [], ClientSecretAuth: [] }],
        responses: { "200": { description: "List of client credentials" } },
      },
      post: {
        tags: ["Credentials"],
        summary: "Issue new client credentials (Admin only)",
        security: [{ BearerAuth: [] }, { ClientIdAuth: [], ClientSecretAuth: [] }],
        responses: { "201": { description: "Client credentials generated" } },
      },
    },
    "/api/v1/admin/credentials/{id}": {
      get: {
        tags: ["Credentials"],
        summary: "Get client credential details and logs (Admin only)",
        security: [{ BearerAuth: [] }, { ClientIdAuth: [], ClientSecretAuth: [] }],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
        responses: { "200": { description: "Credential details" } },
      },
      patch: {
        tags: ["Credentials"],
        summary: "Update client credential (Admin only)",
        security: [{ BearerAuth: [] }, { ClientIdAuth: [], ClientSecretAuth: [] }],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
        responses: { "200": { description: "Credential updated" } },
      },
      delete: {
        tags: ["Credentials"],
        summary: "Revoke client credential (Admin only)",
        security: [{ BearerAuth: [] }, { ClientIdAuth: [], ClientSecretAuth: [] }],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
        responses: { "200": { description: "Credential revoked" } },
      },
    },
    "/api/v1/admin/analytics/overview": {
      get: {
        tags: ["Analytics"],
        summary: "Platform overview metrics (Admin only)",
        security: [{ BearerAuth: [] }, { ClientIdAuth: [], ClientSecretAuth: [] }],
        responses: { "200": { description: "Summary metrics" } },
      },
    },
    "/api/v1/admin/analytics/credentials": {
      get: {
        tags: ["Analytics"],
        summary: "Client credentials usage analytics (Admin only)",
        security: [{ BearerAuth: [] }, { ClientIdAuth: [], ClientSecretAuth: [] }],
        responses: { "200": { description: "Credentials analytics" } },
      },
    },
    "/api/v1/admin/analytics/origins": {
      get: {
        tags: ["Analytics"],
        summary: "Caller origins and traffic metrics (Admin only)",
        security: [{ BearerAuth: [] }, { ClientIdAuth: [], ClientSecretAuth: [] }],
        responses: { "200": { description: "Origins analytics" } },
      },
    },
    "/api/v1/admin/status": {
      get: {
        tags: ["Admin Settings"],
        summary: "Integration health: Stripe, Twilio, email, database, Valkey (Admin only)",
        description: "Results are cached for 60 seconds. Pass `refresh=1` to re-run every check.",
        security: [{ BearerAuth: [] }, { ClientIdAuth: [], ClientSecretAuth: [] }],
        parameters: [{ name: "refresh", in: "query", schema: { type: "string", enum: ["1"] } }],
        responses: {
          "200": {
            description:
              "`{ overall, checkedAt, cached, integrations: [{ id, name, state, latencyMs, message, details, checkedAt }] }`, where state is operational | degraded | down | not_configured",
          },
        },
      },
    },
    "/api/v1/admin/settings/signup": {
      get: {
        tags: ["Admin Settings"],
        summary: "Public signup setting (Admin only)",
        security: [{ BearerAuth: [] }, { ClientIdAuth: [], ClientSecretAuth: [] }],
        responses: { "200": { description: "`{ settings: { signup_enabled } }`" } },
      },
      post: {
        tags: ["Admin Settings"],
        summary: "Turn public signup on or off (Admin only)",
        security: [{ BearerAuth: [] }, { ClientIdAuth: [], ClientSecretAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { type: "object", required: ["signup_enabled"], properties: { signup_enabled: { type: "boolean" } } },
            },
          },
        },
        responses: { "200": { description: "Saved" } },
      },
    },
    "/api/v1/admin/settings/twilio": {
      get: {
        tags: ["Admin Settings"],
        summary: "Twilio SMS settings, masked (Admin only)",
        security: [{ BearerAuth: [] }, { ClientIdAuth: [], ClientSecretAuth: [] }],
        responses: { "200": { description: "Masked settings" } },
      },
      post: {
        tags: ["Admin Settings"],
        summary: "Save Twilio settings, or `{ action: \"test\" }` to check them (Admin only)",
        description: "The auth token is encrypted at rest and never returned. Testing does not send an SMS.",
        security: [{ BearerAuth: [] }, { ClientIdAuth: [], ClientSecretAuth: [] }],
        requestBody: {
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  action: { type: "string", enum: ["test"] },
                  twilio_account_sid: { type: "string", example: "AC…" },
                  twilio_auth_token: { type: "string", format: "password" },
                  twilio_verify_service_sid: { type: "string", example: "VA…" },
                  twilio_enabled: { type: "boolean" },
                },
              },
            },
          },
        },
        responses: { "200": { description: "Saved / test passed" }, "400": { description: "Invalid settings or test failed" } },
      },
    },
    "/api/v1/scopes": {
      get: {
        tags: ["Credentials"],
        summary: "List all available API permission scopes (Admin only)",
        security: [{ BearerAuth: [] }, { ClientIdAuth: [], ClientSecretAuth: [] }],
        responses: { "200": { description: "List of scopes" } },
      },
    },
    "/api/v1/webhooks/stripe": {
      post: {
        tags: ["Webhooks"],
        summary: "Stripe billing webhook",
        description: "Authenticated by the `Stripe-Signature` header. Configure the signing secret in Admin → Settings.",
        responses: {
          "200": { description: "Event processed (or duplicate)" },
          "400": { description: "Invalid signature" },
        },
      },
    },
    "/api/v1/webhooks/provision": {
      post: {
        tags: ["Webhooks"],
        summary: "External billing provisioning webhook",
        description: "Requires the `x-webhook-secret` header to match the server's WEBHOOK_SECRET.",
        parameters: [
          { name: "x-webhook-secret", in: "header", required: true, schema: { type: "string" } },
        ],
        responses: {
          "200": { description: "Webhook processed" },
          "401": { description: "Missing or invalid webhook secret" },
        },
      },
    },
  },
};

export const openApiSpec = userOpenApiSpec;

export function getUserOpenApiSpec() {
  return userOpenApiSpec;
}

export function getAdminOpenApiSpec() {
  return adminOpenApiSpec;
}
