export function getOpenApiServers() {
  const appEnv = (process.env.APP_ENV || process.env.NEXT_PUBLIC_APP_ENV || "local").trim().toLowerCase();
  const isLocal = appEnv === "local";

  const swaggerServerUrl =
    process.env.SWAGGER_SERVER_URL?.replace(/\/+$/, "") ||
    process.env.NEXT_PUBLIC_SWAGGER_SERVER_URL?.replace(/\/+$/, "") ||
    process.env.SWAGGER_URL?.replace(/\/+$/, "");

  if (isLocal) {
    const localUrl = swaggerServerUrl || "http://localhost:3000";
    return [
      {
        url: localUrl,
        description: "Local Server",
      },
    ];
  }

  const serverUrl =
    swaggerServerUrl ||
    process.env.NEXT_PUBLIC_APP_URL?.replace(/\/+$/, "") ||
    process.env.APP_URL?.replace(/\/+$/, "") ||
    "https://auth.daywalker.dev";

  const description =
    appEnv === "production"
      ? "Production Server"
      : `${appEnv.charAt(0).toUpperCase() + appEnv.slice(1)} Server`;

  return [
    {
      url: serverUrl,
      description,
    },
  ];
}

const SIGNATURE_HEADER_PARAMS = [
  {
    name: "Signature-Input",
    in: "header",
    required: false,
    schema: { type: "string" },
    description:
      "OPTIONAL. Leave empty in Swagger UI (it cannot compute signatures; placeholder values are rejected with 401). RFC 9421 signature parameters, e.g. `sig1=(\"@method\" \"@path\" \"@authority\" \"content-digest\");created=<unix>;keyid=\"<keyId>\";alg=\"ed25519\"`. `created` must be within 300 seconds of the server clock. The `keyid` must be registered via POST /api/v1/keys/register.",
  },
  {
    name: "Signature",
    in: "header",
    required: false,
    schema: { type: "string" },
    description: "OPTIONAL. Leave empty unless sending a real signed request. Format `sig1=:<base64>:`. RFC 9421 Ed25519 signature over the signature base of the covered components. Each signature is single-use.",
  },
  {
    name: "Content-Digest",
    in: "header",
    required: false,
    schema: { type: "string" },
    description: "OPTIONAL. Leave empty unless sending a real signed request. Format `sha-256=:<base64>:`. RFC 9530 SHA-256 digest of the exact request body. A mismatch is rejected with 400 DIGEST_MISMATCH.",
  },
];

const ALLOWLIST_DESCRIPTION =
  "Optional allowlist of callers. Each entry is an IP address (203.0.113.7), a CIDR range (198.51.100.0/24), a domain (api.myapp.com), or a wildcard domain (*.myapp.com, subdomains only). IP and CIDR entries are matched against the caller's real connecting IP as reported by the edge. Domain and wildcard entries need a proven hostname: either the request is signed for that domain (RFC 9421 headers, key registered via POST /api/v1/keys/register), which works wherever the caller is hosted, or the hostname in Origin / Referer / X-Caller-Origin has DNS records that include the connecting IP. Empty allows any caller.";

const sharedSecuritySchemes = {
  ApiKeyAuth: {
    type: "apiKey" as const,
    in: "header" as const,
    name: "x-api-token",
    description: "Your Service API token (`srv_live_...`) passed in headers for service consumption.",
  },
  BearerAuth: {
    type: "http" as const,
    scheme: "bearer",
    bearerFormat: "JWT",
    description: "JWT access token or Bearer API key (`srv_live_...`) for authentication.",
  },
  DPoPAuth: {
    type: "http" as const,
    scheme: "bearer",
    description: "OAuth 2.0 DPoP access token passed as `Authorization: DPoP <token>` accompanied by a `DPoP` proof header.",
  },
  ClientIdAuth: {
    type: "apiKey" as const,
    in: "header" as const,
    name: "x-client-id",
    description: "Client ID (`client_live_...`) for programmatic client authentication.",
  },
  ClientSecretAuth: {
    type: "apiKey" as const,
    in: "header" as const,
    name: "x-client-secret",
    description: "Client Secret (`sec_live_...`) paired with x-client-id for programmatic API access.",
  },
  BasicClientAuth: {
    type: "http" as const,
    scheme: "basic",
    description: "HTTP Basic authentication using base64(clientId:clientSecret).",
  },
};

const sharedSchemas = {
  User: {
    type: "object",
    properties: {
      id: { type: "string", example: "usr_abc123" },
      email: { type: "string", format: "email", example: "developer@company.com" },
      name: { type: "string", example: "Alex Developer" },
      role: { type: "string", enum: ["ADMIN", "USER"], example: "USER" },
      tierId: { type: "string", nullable: true, example: "tier_free" },
      tier: { $ref: "#/components/schemas/Tier" },
      emailVerifiedAt: { type: "string", format: "date-time", nullable: true },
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
      isActive: { type: "boolean", example: true },
      isArchived: { type: "boolean", example: false },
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
      serviceId: { type: "string", example: "srv_abc123", description: "The token's primary service" },
      additionalServices: {
        type: "array",
        description: "Further services this same token covers, so one set of credentials serves several services",
        items: {
          type: "object",
          properties: {
            serviceId: { type: "string", example: "srv_def456" },
            service: { $ref: "#/components/schemas/Service" },
          },
        },
      },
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
    required: ["token"],
    properties: {
      token: {
        type: "string",
        description:
          "The raw API token provided by the client application (srv_live_...). No service is named: the service served is the first one both this token and the calling client's credentials (access token) cover.",
        example: "srv_live_demo111111111111111111111111111111111111111111111111111111111111",
      },
    },
  },
  TokenValidateResponse: {
    type: "object",
    properties: {
      valid: { type: "boolean", example: true },
      serviceSlug: { type: "string", example: "fast-geo-ip", description: "The service this call was served and rate limited as" },
      services: {
        type: "array",
        items: { type: "string" },
        example: ["fast-geo-ip", "pdf-render"],
        description: "Every service slug this token can be used for (one entry for single-service tokens)",
      },
      tokenId: { type: "string", example: "tok_12345" },
      tokenName: { type: "string", example: "Production Geo Backend" },
      userId: { type: "string", example: "usr_abc123" },
      licenseKey: { type: "string", example: "4f9d2b1a8c3e...", description: "Derived hourly HKDF-SHA256 license key for the service. Absent on failed validation." },
      licenseExpiresAt: { type: "string", format: "date-time", example: "2026-10-18T08:00:00.000Z" },
      stage: { type: "string", enum: ["draft", "testing", "live"], example: "live" },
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
  TokenValidationErrorResponse: {
    type: "object",
    properties: {
      valid: { type: "boolean", example: false },
      error: {
        type: "string",
        example: "INVALID_TOKEN",
        description:
          "Error code identifying the validation failure (e.g. INVALID_REQUEST, INVALID_TOKEN, REVOKED, EXPIRED, ACCESS_TOKEN_EXPIRED, DOMAIN_MISMATCH, SERVICE_NOT_GRANTED, SERVICE_REVOKED, SERVICE_SUSPENDED, STAGE_REJECTION, RATE_LIMITED).",
      },
      message: { type: "string", example: "Invalid or nonexistent API token" },
      allowedOrigins: {
        type: "array",
        items: { type: "string" },
        nullable: true,
        example: ["api.myapp.com"],
        description: "List of allowed caller origins (returned on DOMAIN_MISMATCH).",
      },
      retryAfter: {
        type: "integer",
        nullable: true,
        example: 12,
        description: "Seconds until rate limit reset (returned on 429 RATE_LIMITED).",
      },
      rateLimit: {
        type: "object",
        nullable: true,
        description: "Per-minute sliding rate limit window (returned on 429 RATE_LIMITED).",
        properties: {
          limit: { type: "integer", example: 120 },
          remaining: { type: "integer", example: 0 },
          reset: { type: "integer", example: 1775000000 },
        },
      },
      rateLimitHourly: {
        type: "object",
        nullable: true,
        description: "Per-hour sliding rate limit window (returned on 429 RATE_LIMITED).",
        properties: {
          limit: { type: "integer", example: 3000 },
          remaining: { type: "integer", example: 850 },
          reset: { type: "integer", example: 1775003540 },
        },
      },
    },
  },
  SigningKeyRegistrationRequest: {
    type: "object",
    required: ["keyId", "domain", "publicKey"],
    properties: {
      keyId: { type: "string", example: "key_ed25519_2026_10" },
      domain: { type: "string", example: "api.myservice.com" },
      publicKey: {
        type: "object",
        required: ["kty", "crv", "x"],
        properties: {
          kty: { type: "string", example: "OKP" },
          crv: { type: "string", example: "Ed25519" },
          x: { type: "string", description: "Base64URL-encoded 32-byte public key", example: "11qYAYKxCrfVS_7TyWQHOg7hcvPapiMlrwIaaPcHURo" },
        },
      },
      instanceId: { type: "string", example: "worker-1", description: "Optional instance identifier (1-64 chars of [A-Za-z0-9_.-]). Replaces previous key for the same slot with a 10-minute rotation grace period." },
      expiresAt: { type: "string", format: "date-time", example: "2026-11-18T00:00:00.000Z", description: "Optional ISO date-time string when the key expires and becomes revoked." },
      ttlSeconds: { type: "integer", minimum: 3600, maximum: 2592000, example: 86400, description: "Optional lifetime in seconds (1 hour to 30 days) to compute key expiration." },
    },
  },
  SigningKeyRecord: {
    type: "object",
    properties: {
      id: { type: "string", example: "sk_abc123" },
      serviceId: { type: "string", example: "srv_abc123" },
      keyId: { type: "string", example: "key_ed25519_2026_10" },
      domain: { type: "string", example: "api.myservice.com" },
      algorithm: { type: "string", example: "ed25519" },
      status: { type: "string", enum: ["ACTIVE", "ROTATING", "REVOKED"], example: "ACTIVE" },
      instanceId: { type: "string", nullable: true, example: "worker-1" },
      createdAt: { type: "string", format: "date-time" },
      expiresAt: { type: "string", format: "date-time", nullable: true },
      lastUsedAt: { type: "string", format: "date-time", nullable: true },
    },
  },
  OAuthTokenRequest: {
    type: "object",
    required: ["grant_type"],
    properties: {
      grant_type: {
        type: "string",
        enum: ["client_credentials", "refresh_token"],
        example: "client_credentials",
        description:
          "`client_credentials`: authenticate with the API key (Bearer) and an RFC 9421 signature. `refresh_token`: trade a refresh token for a new access token.",
      },
      refresh_token: { type: "string", description: "Required for `refresh_token`", example: "eyJhbGciOiJFZERTQSI..." },
      scope: {
        type: "string",
        example: "gigpulse devpulse",
        description:
          "Optional space-delimited service slugs to narrow the grant to (least privilege). Defaults to every service the credentials cover and may use. A refresh can narrow the original scope, never widen it. A slug that isn't allowed is refused with 403 `invalid_scope`.",
      },
      expires_in: { type: "integer", minimum: 300, maximum: 900, default: 900, description: "Access token lifetime in seconds (5 to 15 minutes)" },
    },
  },
  OAuthTokenResponse: {
    type: "object",
    properties: {
      access_token: { type: "string", description: "Signed EdDSA JWT (`typ: at+jwt`, RFC 9068) listing every granted service, with a `user` object (UUID v7 `id`, `name`, `email`), `jti`, `sid`, `iss`, `aud`, `iat`, `nbf` and `exp`", example: "eyJhbGciOiJFZERTQSI..." },
      token_type: { type: "string", enum: ["DPoP"], example: "DPoP", description: "Always `DPoP`: both tokens are bound to the key of the request's DPoP proof (`cnf.jkt`, RFC 9449) and must be used with `Authorization: DPoP` plus a proof carrying `ath`" },
      expires_in: { type: "integer", example: 900, description: "Seconds until the access token expires" },
      expires_at: { type: "integer", example: 1791565407, description: "Unix seconds" },
      refresh_token: {
        type: "string",
        description: "Single-use (refresh token rotation): every refresh returns a new one and the old one stops working. Tokens of one session form a family stored in the database; replaying any used one revokes the whole family and the client must authenticate again.",
      },
      refresh_expires_in: { type: "integer", example: 2592000, description: "Seconds until the session ends and the client must authenticate again" },
      scope: { type: "string", example: "gigpulse devpulse" },
      services: {
        type: "array",
        items: { type: "string" },
        example: ["gigpulse", "devpulse"],
        description:
          "Every service slug the access token is valid for. The JWT carries the same list in its `services` claim and in `aud`; `service` / `limits` / `features` describe the first one, and `service_limits` / `service_features` every one by slug.",
      },
      jwks_uri: { type: "string", example: "https://auth.daywalker.dev/.well-known/jwks.json" },
    },
  },
  JwksResponse: {
    type: "object",
    properties: {
      keys: {
        type: "array",
        items: {
          type: "object",
          properties: {
            kty: { type: "string", example: "OKP" },
            crv: { type: "string", example: "Ed25519" },
            kid: { type: "string", example: "daywalker_lease_2026_10" },
            x: { type: "string", example: "..." },
            use: { type: "string", example: "sig" },
            alg: { type: "string", example: "EdDSA" },
          },
        },
      },
    },
  },
  OAuthIntrospectionRequest: {
    type: "object",
    required: ["token"],
    properties: {
      token: { type: "string", example: "eyJhbGciOiJFZERTQSIsImtpZCI6..." },
      token_type_hint: {
        type: "string",
        enum: ["access_token", "refresh_token"],
        description: "Optional. Only decides which verifier is tried first; a wrong hint costs a little time, never correctness.",
        example: "access_token",
      },
    },
  },
  OAuthIntrospectionResponse: {
    type: "object",
    required: ["active"],
    description: "RFC 7662 §2.2. When `active` is false it is the only property present.",
    properties: {
      active: { type: "boolean", example: true },
      scope: { type: "string", example: "gigpulse devpulse" },
      client_id: { type: "string", example: "tok_12345" },
      token_type: { type: "string", enum: ["DPoP"], example: "DPoP" },
      exp: { type: "integer", example: 1761950400 },
      iat: { type: "integer", example: 1761949500 },
      nbf: { type: "integer", example: 1761949500 },
      sub: { type: "string", example: "tok_12345" },
      aud: { type: "array", items: { type: "string" }, example: ["gigpulse", "devpulse"] },
      iss: { type: "string", example: "https://auth.daywalker.dev" },
      jti: { type: "string", example: "2f1c0f2a-1b8e-4f0b-9a6f-2c9a1c6f1a2b" },
      cnf: {
        type: "object",
        description: "RFC 7800 confirmation claim: the DPoP key thumbprint the token is bound to.",
        properties: { jkt: { type: "string", example: "0ZcOCORZNYy-DWpqq30jZyJGHTN0d2HglBV3uiguA4I" } },
      },
      services: { type: "array", items: { type: "string" }, example: ["gigpulse", "devpulse"] },
    },
  },
  OAuthRevocationRequest: {
    type: "object",
    required: ["token"],
    properties: {
      token: { type: "string", example: "eyJhbGciOiJFZERTQSIsImtpZCI6..." },
      token_type_hint: { type: "string", enum: ["access_token", "refresh_token"], example: "refresh_token" },
    },
  },
  AuthorizationServerMetadata: {
    type: "object",
    properties: {
      issuer: { type: "string", example: "https://auth.daywalker.dev" },
      token_endpoint: { type: "string", example: "https://auth.daywalker.dev/api/v1/oauth/token" },
      jwks_uri: { type: "string", example: "https://auth.daywalker.dev/.well-known/jwks.json" },
      introspection_endpoint: { type: "string", example: "https://auth.daywalker.dev/api/v1/oauth/introspect" },
      revocation_endpoint: { type: "string", example: "https://auth.daywalker.dev/api/v1/oauth/revoke" },
      grant_types_supported: { type: "array", items: { type: "string" }, example: ["client_credentials", "refresh_token"] },
      token_endpoint_auth_methods_supported: { type: "array", items: { type: "string" }, example: ["private_key_jwt"] },
      dpop_signing_alg_values_supported: { type: "array", items: { type: "string" }, example: ["EdDSA", "ES256"] },
      scopes_supported: { type: "array", items: { type: "string" }, example: ["services:read", "tokens:read"] },
      service_documentation: { type: "string", example: "https://auth.daywalker.dev/docs" },
      access_token_lifetime_seconds: { type: "integer", example: 900 },
      refresh_token_lifetime_seconds: { type: "integer", example: 2592000 },
    },
  },
  HealthResponse: {
    type: "object",
    properties: {
      status: { type: "string", enum: ["ok", "degraded"], example: "ok" },
      database: { type: "boolean", example: true },
      valkey: { type: "boolean", example: true },
      version: { type: "string", example: "1.0.0", description: "APP_VERSION of the running build, or `unknown`." },
      commit: { type: "string", example: "9f2c1ab4de01", description: "Short APP_COMMIT of the running build, or `unknown`." },
      environment: { type: "string", example: "production", description: "APP_ENV: `local`, `staging` or `production`." },
      uptime: { type: "integer", example: 86400, description: "Whole seconds this instance has been serving." },
    },
  },
  PublicStatusResponse: {
    type: "object",
    description: "Coarse platform status. Contains no hostnames, versions, latencies or error text.",
    properties: {
      status: { type: "string", enum: ["operational", "degraded", "down"], example: "operational" },
      components: {
        type: "array",
        items: {
          type: "object",
          properties: {
            name: { type: "string", enum: ["API", "Database", "Cache", "Email", "Billing"], example: "Database" },
            state: { type: "string", enum: ["operational", "degraded", "down"], example: "operational" },
          },
        },
      },
      updatedAt: { type: "string", format: "date-time" },
    },
  },
  TokenConnectRequest: {
    type: "object",
    required: ["domain"],
    properties: {
      domain: { type: "string", example: "sonalyze.daywalker.dev" },
      action: { type: "string", enum: ["verify", "connect"], default: "verify", example: "connect" },
      force: { type: "boolean", default: false, example: false },
    },
  },
  TokenConnectResponse: {
    type: "object",
    properties: {
      success: { type: "boolean", example: true },
      domain: { type: "string", example: "sonalyze.daywalker.dev" },
      keys: {
        type: "object",
        properties: {
          ok: { type: "boolean", example: true },
          keyIds: { type: "array", items: { type: "string" }, example: ["key_ed25519_2026_10"] },
          error: { type: "string", nullable: true },
        },
      },
      allowlist: { type: "array", items: { type: "string" }, example: ["sonalyze.daywalker.dev"] },
      added: { type: "boolean", example: true },
      setup: {
        type: "object",
        properties: {
          install: { type: "string", example: "npm install @shelbyb/daywalker-sdk" },
          init: { type: "string", example: "npx daywalker init --domain sonalyze.daywalker.dev --service sonalyze" },
          initDigitalOcean: { type: "string" },
          check: { type: "string", example: "npx daywalker check" },
          env: { type: "array", items: { type: "string" } },
        },
      },
      message: { type: "string", example: "sonalyze.daywalker.dev is connected: its signed requests will be accepted." },
    },
  },
  BillingCheckoutRequest: {
    type: "object",
    properties: {
      tierId: { type: "string", example: "tier_pro" },
      tierSlug: { type: "string", example: "pro" },
      serviceId: { type: "string", example: "srv_abc123" },
      serviceSlug: { type: "string", example: "fast-geo-ip" },
    },
  },
  BillingCheckoutResponse: {
    type: "object",
    properties: {
      success: { type: "boolean", example: true },
      sessionId: { type: "string", nullable: true, example: "cs_test_..." },
      url: { type: "string", nullable: true, example: "https://checkout.stripe.com/..." },
      isFree: { type: "boolean", example: false },
      simulated: { type: "boolean", example: false },
      message: { type: "string", example: "Checkout session created successfully" },
    },
  },
  AuthSignupRequest: {
    type: "object",
    required: ["email", "password"],
    properties: {
      email: { type: "string", format: "email", example: "user@example.com" },
      password: { type: "string", format: "password", example: "SecurePassword123!" },
      name: { type: "string", example: "Jane Doe" },
    },
  },
  AuthLoginRequest: {
    type: "object",
    required: ["email", "password"],
    properties: {
      email: { type: "string", format: "email", example: "user@example.com" },
      password: { type: "string", format: "password", example: "SecurePassword123!" },
    },
  },
  AuthResponse: {
    type: "object",
    properties: {
      success: { type: "boolean", example: true },
      user: { $ref: "#/components/schemas/User" },
      token: { type: "string", example: "eyJhbGciOiJIUzI1Ni..." },
      mfaRequired: { type: "boolean", example: false },
      mfaToken: { type: "string", nullable: true },
      mfaMethods: { type: "array", items: { type: "string" }, example: ["totp", "sms"] },
    },
  },
  PasswordResetRequest: {
    type: "object",
    required: ["email"],
    properties: {
      email: { type: "string", format: "email", example: "user@example.com" },
    },
  },
  PasswordResetConfirm: {
    type: "object",
    required: ["token", "password"],
    properties: {
      token: { type: "string", example: "tok_reset_12345" },
      password: { type: "string", format: "password", example: "NewSecurePassword123!" },
    },
  },
  VerifyEmailRequest: {
    type: "object",
    required: ["token"],
    properties: {
      token: { type: "string", example: "tok_verify_12345" },
    },
  },
  MfaStatusResponse: {
    type: "object",
    properties: {
      enabled: { type: "boolean", example: false },
      secret: { type: "string", nullable: true },
      qrCodeUrl: { type: "string", nullable: true },
    },
  },
  MfaSetupResponse: {
    type: "object",
    properties: {
      success: { type: "boolean", example: true },
      message: { type: "string", example: "MFA enabled successfully" },
      recoveryCodes: { type: "array", items: { type: "string" }, example: ["ABCD-EFGH-IJKL"] },
    },
  },
  MfaSmsStatusResponse: {
    type: "object",
    properties: {
      enabled: { type: "boolean", example: false },
      phone_number: { type: "string", nullable: true, example: "+15551234567" },
    },
  },
  MfaChallengeRequest: {
    type: "object",
    required: ["mfaToken", "code"],
    properties: {
      mfaToken: { type: "string", description: "Temporary MFA challenge token from login", example: "mfa_chal_123" },
      code: { type: "string", description: "6-digit TOTP, SMS, or recovery verification code", example: "123456" },
      method: { type: "string", enum: ["totp", "sms"], default: "totp", example: "totp" },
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
  AdminAnalyticsOverview: {
    type: "object",
    properties: {
      summary: {
        type: "object",
        properties: {
          totalRequests: { type: "integer", example: 45000 },
          activeServicesCount: { type: "integer", example: 12 },
          activeUsersCount: { type: "integer", example: 140 },
          activeTokensCount: { type: "integer", example: 320 },
          totalRateLimitedRequests: { type: "integer", example: 85 },
        },
      },
    },
  },
  AdminAnalyticsCredentials: {
    type: "object",
    properties: {
      credentials: {
        type: "array",
        items: {
          type: "object",
          properties: {
            id: { type: "string" },
            name: { type: "string" },
            clientId: { type: "string" },
            callsCount: { type: "integer" },
          },
        },
      },
    },
  },
  AdminAnalyticsOrigins: {
    type: "object",
    properties: {
      origins: {
        type: "array",
        items: {
          type: "object",
          properties: {
            origin: { type: "string", example: "api.customer.com" },
            requestCount: { type: "integer", example: 12400 },
            isVerified: { type: "boolean", example: true },
          },
        },
      },
    },
  },
  AuditLog: {
    type: "object",
    properties: {
      id: { type: "string", example: "aud_12345" },
      action: { type: "string", example: "token.create" },
      targetType: { type: "string", example: "token" },
      targetId: { type: "string", example: "tok_12345" },
      actorId: { type: "string", nullable: true, example: "usr_abc123" },
      actorEmail: { type: "string", nullable: true, example: "admin@example.com" },
      actorRole: { type: "string", nullable: true, example: "ADMIN" },
      ipAddress: { type: "string", nullable: true, example: "203.0.113.1" },
      userAgent: { type: "string", nullable: true, example: "Mozilla/5.0..." },
      metadata: { type: "object", nullable: true },
      createdAt: { type: "string", format: "date-time" },
    },
  },
  AuditLogListResponse: {
    type: "object",
    properties: {
      success: { type: "boolean", example: true },
      logs: { type: "array", items: { $ref: "#/components/schemas/AuditLog" } },
      total: { type: "integer", example: 142 },
      page: { type: "integer", example: 1 },
      pageSize: { type: "integer", example: 25 },
    },
  },
  IntegrationStatus: {
    type: "object",
    properties: {
      id: { type: "string", example: "postgres" },
      name: { type: "string", example: "PostgreSQL Database" },
      state: { type: "string", enum: ["operational", "degraded", "down", "not_configured"], example: "operational" },
      latencyMs: { type: "number", example: 2.4 },
      message: { type: "string", example: "Connected successfully" },
      details: { type: "object", nullable: true },
      checkedAt: { type: "string", format: "date-time" },
    },
  },
  StatusResponse: {
    type: "object",
    properties: {
      overall: { type: "string", enum: ["operational", "degraded", "down"], example: "operational" },
      checkedAt: { type: "string", format: "date-time" },
      cached: { type: "boolean", example: false },
      integrations: { type: "array", items: { $ref: "#/components/schemas/IntegrationStatus" } },
    },
  },
  SystemSettingsResponse: {
    type: "object",
    properties: {
      success: { type: "boolean", example: true },
      settings: {
        type: "object",
        properties: {
          stripe_publishable_key: { type: "string", example: "pk_test_..." },
          stripe_secret_key_masked: { type: "string", example: "sk_test...1234" },
          stripe_has_secret_key: { type: "boolean", example: true },
          stripe_webhook_secret_masked: { type: "string", example: "whsec_...5678" },
          stripe_has_webhook_secret: { type: "boolean", example: true },
          stripe_currency: { type: "string", example: "usd" },
          stripe_test_mode: { type: "boolean", example: true },
        },
      },
    },
  },
  EmailSettingsResponse: {
    type: "object",
    properties: {
      success: { type: "boolean", example: true },
      settings: {
        type: "object",
        properties: {
          smtp_host: { type: "string", example: "smtp.sendgrid.net" },
          smtp_port: { type: "string", example: "587" },
          smtp_secure: { type: "boolean", example: false },
          smtp_user: { type: "string", example: "apikey" },
          smtp_has_password: { type: "boolean", example: true },
          smtp_from_email: { type: "string", example: "auth@example.com" },
          smtp_from_name: { type: "string", example: "Daywalker Auth" },
        },
      },
    },
  },
  RetentionSettingsResponse: {
    type: "object",
    properties: {
      success: { type: "boolean", example: true },
      settings: {
        type: "object",
        properties: {
          usage_log_retention_days: { type: "integer", example: 90 },
          audit_log_retention_days: { type: "integer", example: 365 },
        },
      },
    },
  },
  ScopeListResponse: {
    type: "object",
    properties: {
      scopes: {
        type: "array",
        items: {
          type: "object",
          properties: {
            scope: { type: "string", example: "services:read" },
            description: { type: "string", example: "View registered services and rate limits" },
          },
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
  TokenUsageLog: {
    type: "object",
    properties: {
      id: { type: "string", example: "log_123" },
      tokenId: { type: "string", example: "tok_12345" },
      serviceId: { type: "string", example: "srv_abc123" },
      statusCode: { type: "integer", example: 200 },
      errorCode: { type: "string", nullable: true, example: null },
      errorMessage: { type: "string", nullable: true, example: null },
      origin: { type: "string", nullable: true, example: "https://api.myapp.com" },
      referer: { type: "string", nullable: true, example: "https://api.myapp.com/docs" },
      ipAddress: { type: "string", nullable: true, example: "192.168.1.10" },
      userAgent: { type: "string", nullable: true, example: "Mozilla/5.0" },
      timestamp: { type: "string", format: "date-time" },
      service: {
        type: "object",
        nullable: true,
        properties: {
          name: { type: "string", example: "Fast Geo IP API" },
          slug: { type: "string", example: "fast-geo-ip" },
        },
      },
      apiToken: {
        type: "object",
        nullable: true,
        properties: {
          name: { type: "string", example: "Production Geo Backend" },
          keyPrefix: { type: "string", example: "srv_live_demo1111..." },
        },
      },
    },
  },
  TokenLogsResponse: {
    type: "object",
    properties: {
      success: { type: "boolean", example: true },
      logs: {
        type: "array",
        items: { $ref: "#/components/schemas/TokenUsageLog" },
      },
      total: { type: "integer", example: 1 },
      page: { type: "integer", example: 1 },
      pageSize: { type: "integer", example: 50 },
      totalPages: { type: "integer", example: 1 },
    },
  },
  TokenIdLogsResponse: {
    type: "object",
    properties: {
      success: { type: "boolean", example: true },
      token: { $ref: "#/components/schemas/ApiToken" },
      logs: {
        type: "array",
        items: { $ref: "#/components/schemas/TokenUsageLog" },
      },
      total: { type: "integer", example: 1 },
      page: { type: "integer", example: 1 },
      pageSize: { type: "integer", example: 50 },
      totalPages: { type: "integer", example: 1 },
    },
  },
};

const userPaths = {
  "/api/health": {
    get: {
      tags: ["Health"],
      summary: "Service health probe",
      description: "Liveness and readiness probe for load balancers. Returns 200 when database is operational, 503 when degraded.",
      responses: {
        "200": {
          description: "Service is healthy and ready",
          content: { "application/json": { schema: { $ref: "#/components/schemas/HealthResponse" } } },
        },
        "503": {
          description: "Service is degraded or database unreachable",
          content: { "application/json": { schema: { $ref: "#/components/schemas/HealthResponse" } } },
        },
      },
    },
  },
  "/api/v1/status": {
    get: {
      tags: ["Health"],
      summary: "Coarse public platform status",
      description:
        "Unauthenticated, consumer-facing health: one state per component so an integrator can tell whether failing calls are their fault or the platform's. Backed by the same checks as the admin System Status page, projected down to `operational` / `degraded` / `down`; integrations that are not configured are omitted rather than reported as outages. The human-readable version is at /status.",
      responses: {
        "200": {
          description: "Current coarse status",
          content: { "application/json": { schema: { $ref: "#/components/schemas/PublicStatusResponse" } } },
        },
      },
    },
  },
  "/.well-known/jwks.json": {
    get: {
      tags: ["Authentication"],
      summary: "Public JWKS for access token verification",
      description: "Daywalker Auth's public token-signing keys conforming to RFC 7517. Used to verify EdDSA access token JWTs locally.",
      responses: {
        "200": {
          description: "Public JWKS response",
          content: { "application/json": { schema: { $ref: "#/components/schemas/JwksResponse" } } },
        },
      },
    },
  },
  "/.well-known/oauth-authorization-server": {
    get: {
      tags: ["Authentication"],
      summary: "Authorization server metadata (RFC 8414)",
      description:
        "Discovery document so a standard OAuth client can configure itself from the issuer alone: token, introspection and revocation endpoints, the JWKS URI, the supported grants and the DPoP signing algorithms. Note that `scope` at the token endpoint is a space-delimited list of the service slugs the client's credentials cover, which is per-client; `scopes_supported` lists the management API scopes.",
      responses: {
        "200": {
          description: "Authorization server metadata",
          content: { "application/json": { schema: { $ref: "#/components/schemas/AuthorizationServerMetadata" } } },
        },
      },
    },
  },
  "/api/v1/auth/signup": {
    get: {
      tags: ["Authentication"],
      summary: "Check public signup status and query service details",
      description: "Returns whether public registration is enabled. If ?service=<slug> is supplied, verifies if the service is available for automatic signup entitlement.",
      parameters: [
        { name: "service", in: "query", required: false, schema: { type: "string" }, description: "Service slug to verify" },
      ],
      responses: {
        "200": {
          description: "Signup availability status",
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  success: { type: "boolean", example: true },
                  enabled: { type: "boolean", example: true },
                  service: {
                    type: "object",
                    nullable: true,
                    properties: {
                      name: { type: "string" },
                      slug: { type: "string" },
                      description: { type: "string", nullable: true },
                    },
                  },
                  serviceError: { type: "string", nullable: true },
                },
              },
            },
          },
        },
      },
    },
    post: {
      tags: ["Authentication"],
      summary: "Register a new user account",
      requestBody: {
        required: true,
        content: {
          "application/json": { schema: { $ref: "#/components/schemas/AuthSignupRequest" } },
        },
      },
      responses: {
        "201": {
          description: "User registered successfully",
          content: { "application/json": { schema: { $ref: "#/components/schemas/AuthResponse" } } },
        },
        "400": { description: "Invalid input or public signup disabled" },
        "409": { description: "Email already registered" },
      },
    },
  },
  "/api/v1/auth/login": {
    post: {
      tags: ["Authentication"],
      summary: "Sign in with email and password",
      requestBody: {
        required: true,
        content: {
          "application/json": { schema: { $ref: "#/components/schemas/AuthLoginRequest" } },
        },
      },
      responses: {
        "200": {
          description: "Sign in successful or MFA challenge initiated",
          content: { "application/json": { schema: { $ref: "#/components/schemas/AuthResponse" } } },
        },
        "401": { description: "Invalid email or password" },
      },
    },
  },
  "/api/v1/auth/login/mfa": {
    post: {
      tags: ["Authentication"],
      summary: "Submit MFA verification code during sign-in",
      requestBody: {
        required: true,
        content: {
          "application/json": { schema: { $ref: "#/components/schemas/MfaChallengeRequest" } },
        },
      },
      responses: {
        "200": {
          description: "MFA challenge passed, JWT access token issued",
          content: { "application/json": { schema: { $ref: "#/components/schemas/AuthResponse" } } },
        },
        "401": { description: "Invalid or expired MFA token or code" },
      },
    },
  },
  "/api/v1/auth/login/mfa/sms": {
    post: {
      tags: ["Authentication"],
      summary: "Send SMS verification code during MFA sign-in",
      description: "Sends a one-time verification code to the enrolled phone number for an in-progress MFA sign-in challenge.",
      requestBody: {
        required: true,
        content: {
          "application/json": {
            schema: {
              type: "object",
              required: ["mfaToken"],
              properties: {
                mfaToken: { type: "string", description: "MFA challenge token from POST /api/v1/auth/login" },
              },
            },
          },
        },
      },
      responses: {
        "200": {
          description: "SMS code dispatched successfully",
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  success: { type: "boolean", example: true },
                  maskedPhone: { type: "string", example: "+1 ••• ••• ••34" },
                },
              },
            },
          },
        },
        "400": { description: "SMS MFA not enabled or invalid challenge" },
        "401": { description: "MFA challenge expired" },
        "429": { description: "Rate limit exceeded" },
      },
    },
  },
  "/api/v1/auth/logout": {
    post: {
      tags: ["Authentication"],
      summary: "Log out and invalidate session cookie",
      description: "Clears session cookie. Pass `{\"all\": true}` in request body to invalidate all active sessions across all devices.",
      security: [{ BearerAuth: [] }],
      requestBody: {
        required: false,
        content: {
          "application/json": {
            schema: {
              type: "object",
              properties: {
                all: { type: "boolean", default: false, description: "Whether to revoke all active sessions across all devices" },
              },
            },
          },
        },
      },
      responses: {
        "200": {
          description: "Logged out successfully",
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  success: { type: "boolean", example: true },
                  message: { type: "string", example: "Logged out successfully" },
                },
              },
            },
          },
        },
      },
    },
  },
  "/api/v1/auth/password": {
    post: {
      tags: ["Authentication"],
      summary: "Change account password",
      description: "Update the password for the currently signed-in user. Requires the current password. Revokes other active user sessions.",
      security: [{ BearerAuth: [] }],
      requestBody: {
        required: true,
        content: {
          "application/json": {
            schema: {
              type: "object",
              required: ["currentPassword", "newPassword"],
              properties: {
                currentPassword: { type: "string", format: "password", example: "CurrentP@ssw0rd!" },
                newPassword: { type: "string", format: "password", example: "NewSecureP@ssw0rd!2026" },
              },
            },
          },
        },
      },
      responses: {
        "200": {
          description: "Password updated successfully and new session issued",
          content: { "application/json": { schema: { $ref: "#/components/schemas/AuthResponse" } } },
        },
        "400": { description: "Invalid password format or current password incorrect" },
        "401": { description: "Unauthorized" },
      },
    },
  },
  "/api/v1/auth/password/forgot": {
    post: {
      tags: ["Authentication"],
      summary: "Request password reset email",
      requestBody: {
        required: true,
        content: {
          "application/json": { schema: { $ref: "#/components/schemas/PasswordResetRequest" } },
        },
      },
      responses: {
        "200": { description: "Password reset email sent if account exists" },
        "400": { description: "Invalid email address" },
      },
    },
  },
  "/api/v1/auth/password/reset": {
    post: {
      tags: ["Authentication"],
      summary: "Reset account password with token",
      requestBody: {
        required: true,
        content: {
          "application/json": { schema: { $ref: "#/components/schemas/PasswordResetConfirm" } },
        },
      },
      responses: {
        "200": { description: "Password reset successfully" },
        "400": { description: "Invalid or expired token" },
      },
    },
  },
  "/api/v1/auth/verify-email": {
    get: {
      tags: ["Authentication"],
      summary: "Verify email address via token link",
      parameters: [
        { name: "token", in: "query", required: true, schema: { type: "string" }, description: "Verification token from email" },
      ],
      responses: {
        "200": { description: "Email verified successfully" },
        "400": { description: "Invalid or expired verification token" },
      },
    },
    post: {
      tags: ["Authentication"],
      summary: "Verify email address via JSON body",
      requestBody: {
        required: true,
        content: {
          "application/json": { schema: { $ref: "#/components/schemas/VerifyEmailRequest" } },
        },
      },
      responses: {
        "200": { description: "Email verified successfully" },
        "400": { description: "Invalid or expired verification token" },
      },
    },
  },
  "/api/v1/auth/verify-email/resend": {
    post: {
      tags: ["Authentication"],
      summary: "Resend email verification link",
      description: "Sends a new verification link to an unverified email address. Always returns generic success to prevent account enumeration.",
      requestBody: {
        required: true,
        content: {
          "application/json": {
            schema: {
              type: "object",
              required: ["email"],
              properties: {
                email: { type: "string", format: "email", example: "developer@company.com" },
              },
            },
          },
        },
      },
      responses: {
        "200": {
          description: "Verification link sent if account is pending verification",
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  success: { type: "boolean", example: true },
                  message: { type: "string", example: "If that account is waiting for verification, a new link has been sent." },
                },
              },
            },
          },
        },
        "400": { description: "Invalid email address" },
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
  "/api/v1/auth/mfa": {
    get: {
      tags: ["Authentication"],
      summary: "Get TOTP MFA status or setup secret",
      security: [{ BearerAuth: [] }],
      responses: {
        "200": {
          description: "MFA TOTP configuration status and QR code setup URL",
          content: { "application/json": { schema: { $ref: "#/components/schemas/MfaStatusResponse" } } },
        },
      },
    },
    post: {
      tags: ["Authentication"],
      summary: "Enable or verify TOTP MFA",
      security: [{ BearerAuth: [] }],
      requestBody: {
        required: true,
        content: {
          "application/json": {
            schema: {
              type: "object",
              required: ["code"],
              properties: { code: { type: "string", example: "123456" } },
            },
          },
        },
      },
      responses: {
        "200": {
          description: "TOTP MFA verified and enabled",
          content: { "application/json": { schema: { $ref: "#/components/schemas/MfaSetupResponse" } } },
        },
        "400": { description: "Invalid verification code" },
      },
    },
    delete: {
      tags: ["Authentication"],
      summary: "Disable TOTP MFA",
      security: [{ BearerAuth: [] }],
      responses: {
        "200": { description: "TOTP MFA disabled successfully" },
      },
    },
  },
  "/api/v1/auth/mfa/sms": {
    get: {
      tags: ["Authentication"],
      summary: "Get SMS MFA status and configured phone number",
      security: [{ BearerAuth: [] }],
      responses: {
        "200": {
          description: "SMS MFA status",
          content: { "application/json": { schema: { $ref: "#/components/schemas/MfaSmsStatusResponse" } } },
        },
      },
    },
    post: {
      tags: ["Authentication"],
      summary: "Start SMS MFA setup or verify phone code",
      security: [{ BearerAuth: [] }],
      requestBody: {
        required: true,
        content: {
          "application/json": {
            schema: {
              type: "object",
              properties: {
                phone_number: { type: "string", example: "+15551234567" },
                code: { type: "string", example: "123456" },
              },
            },
          },
        },
      },
      responses: {
        "200": { description: "SMS verification code sent or verified" },
        "400": { description: "Invalid phone number or verification code" },
      },
    },
    delete: {
      tags: ["Authentication"],
      summary: "Disable SMS MFA",
      security: [{ BearerAuth: [] }],
      responses: {
        "200": { description: "SMS MFA disabled successfully" },
      },
    },
  },
  "/api/v1/tokens/validate": {
    post: {
      tags: ["Token Validation"],
      summary: "Validate an incoming service API token (Downstream NPM Packages / Microservices)",
      description:
        "High-performance validation endpoint. Checks token authenticity, active status, expiration, per-service entitlement boundaries, and Valkey sliding-window rate limiting. The request names no service: the service served is the first one that both the validated token and the calling client's credentials cover. Validating a token can be performed as a public request with just the user's `token` in the JSON body, or caller provenance can be asserted via `Authorization: DPoP <access_token>` (with mandatory `DPoP` proof header) from `POST /api/v1/oauth/token` or via RFC 9421 per-request HTTP Message Signatures. If the token has an allowlist, the caller must match it, using headers only (never body fields). The caller's real connecting IP (as reported by the edge) is checked against IP and CIDR entries. Domain and wildcard entries match a proven hostname: sign the request for your domain with RFC 9421 Signature-Input/Signature headers and an RFC 9530 Content-Digest (works from any host, CDN, or serverless platform), or send your hostname in Origin / Referer / X-Caller-Origin when its DNS records point at the IP you connect from. An invalid signature is rejected with 401 (INVALID_SIGNATURE) or 400 (DIGEST_MISMATCH); an expired access token with 401 ACCESS_TOKEN_EXPIRED (refresh it).",
      security: [],
      parameters: [
        {
          name: "Authorization",
          in: "header",
          required: false,
          schema: { type: "string" },
          description: "Optional caller credentials: `DPoP <access_token>` or `Bearer <DAYWALKER_API_KEY>` for RFC 9421 signed requests.",
        },
        {
          name: "DPoP",
          in: "header",
          required: false,
          schema: { type: "string" },
          description: "DPoP proof JWT (RFC 9449) required when presenting a DPoP access token in Authorization.",
        },
        ...SIGNATURE_HEADER_PARAMS,
      ],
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
          description: "Bad Request (Missing token or signature digest mismatch)",
          content: { "application/json": { schema: { $ref: "#/components/schemas/TokenValidationErrorResponse" } } },
        },
        "401": {
          description: "Unauthorized (Invalid, nonexistent, revoked, or expired API token, or invalid caller credentials/signature)",
          content: { "application/json": { schema: { $ref: "#/components/schemas/TokenValidationErrorResponse" } } },
        },
        "403": {
          description:
            "Forbidden (domain/origin not allowlisted DOMAIN_MISMATCH, no service shared with caller credentials SERVICE_NOT_GRANTED, service suspended/revoked, service in DRAFT, or service in TESTING without admin token).",
          content: { "application/json": { schema: { $ref: "#/components/schemas/TokenValidationErrorResponse" } } },
        },
        "429": {
          description:
            "Per-minute or per-hour rate limit exceeded. Retry-After gives seconds until window capacity opens.",
          content: { "application/json": { schema: { $ref: "#/components/schemas/TokenValidationErrorResponse" } } },
        },
      },
    },
  },
  "/api/v1/tokens/logs": {
    get: {
      tags: ["Token Management"],
      summary: "List usage telemetry logs for API tokens",
      description: "Returns paginated request and validation telemetry logs across user tokens (or all tokens for admin).",
      security: [{ BearerAuth: [] }, { ApiKeyAuth: [] }],
      parameters: [
        { name: "tokenId", in: "query", schema: { type: "string" }, description: "Filter by token ID" },
        { name: "serviceId", in: "query", schema: { type: "string" }, description: "Filter by service ID" },
        { name: "origin", in: "query", schema: { type: "string" }, description: "Filter by caller origin" },
        { name: "status", in: "query", schema: { type: "string" }, description: "Filter by status: 'errors', 'rate_limited', 'success', or HTTP status code" },
        { name: "search", in: "query", schema: { type: "string" }, description: "Search query across IP, origin, referer, or error" },
        { name: "period", in: "query", schema: { type: "string", enum: ["24h", "7d", "30d", "all"], default: "7d" } },
        { name: "page", in: "query", schema: { type: "integer", default: 1 } },
        { name: "limit", in: "query", schema: { type: "integer", default: 50 } },
      ],
      responses: {
        "200": {
          description: "Token usage logs",
          content: { "application/json": { schema: { $ref: "#/components/schemas/TokenLogsResponse" } } },
        },
        "401": { description: "Unauthorized" },
        "403": { description: "Forbidden" },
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
                serviceId: { type: "string", example: "srv_abc123", description: "The token's primary service" },
                additionalServiceIds: {
                  type: "array",
                  items: { type: "string" },
                  example: ["srv_def456"],
                  description:
                    "Other services this token should also cover (you must be entitled to each). One token and one signing key then serve all of them from the same allowed callers.",
                },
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
                additionalServiceIds: {
                  type: "array",
                  items: { type: "string" },
                  description: "Replaces the list of additional services the token covers (the primary service is unaffected). Omit to leave unchanged.",
                },
                allowedOrigins: {
                  type: "array",
                  items: { type: "string" },
                  description: ALLOWLIST_DESCRIPTION,
                  example: ["api.myapp.com", "*.myapp.com", "203.0.113.7"],
                },
                expiresAt: { type: "string", format: "date-time", nullable: true },
                status: { type: "string", enum: ["ACTIVE", "REVOKED"], example: "ACTIVE" },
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
  "/api/v1/tokens/{id}/logs": {
    get: {
      tags: ["Token Management"],
      summary: "List usage telemetry logs for a specific API token",
      description: "Returns paginated request and validation telemetry logs for the specified token ID.",
      security: [{ BearerAuth: [] }, { ApiKeyAuth: [] }],
      parameters: [
        { name: "id", in: "path", required: true, schema: { type: "string" }, description: "Token ID" },
        { name: "origin", in: "query", schema: { type: "string" }, description: "Filter by caller origin" },
        { name: "status", in: "query", schema: { type: "string" }, description: "Filter by status: 'errors', 'rate_limited', 'success', or HTTP status code" },
        { name: "search", in: "query", schema: { type: "string" }, description: "Search query across IP, origin, referer, or error" },
        { name: "period", in: "query", schema: { type: "string", enum: ["24h", "7d", "30d", "all"], default: "7d" } },
        { name: "page", in: "query", schema: { type: "integer", default: 1 } },
        { name: "limit", in: "query", schema: { type: "integer", default: 50 } },
      ],
      responses: {
        "200": {
          description: "Token usage logs for specific token",
          content: { "application/json": { schema: { $ref: "#/components/schemas/TokenIdLogsResponse" } } },
        },
        "401": { description: "Unauthorized" },
        "403": { description: "Forbidden" },
        "404": { description: "Token not found" },
      },
    },
  },
  "/api/v1/tokens/{id}/connect": {
    post: {
      tags: ["Token Management"],
      summary: "Connect a calling service domain to an API token allowlist",
      description:
        "Inspects registered Ed25519 signing keys for the specified domain and connects the domain to the token's allowlist. Returns CLI setup commands.",
      security: [{ BearerAuth: [] }],
      parameters: [
        { name: "id", in: "path", required: true, schema: { type: "string" } },
      ],
      requestBody: {
        required: true,
        content: {
          "application/json": { schema: { $ref: "#/components/schemas/TokenConnectRequest" } },
        },
      },
      responses: {
        "200": {
          description: "Domain verified or connected successfully",
          content: { "application/json": { schema: { $ref: "#/components/schemas/TokenConnectResponse" } } },
        },
        "400": { description: "Invalid domain or action" },
        "404": { description: "Token not found" },
        "409": { description: "No signing key registered for domain (use force: true to bypass)" },
      },
    },
  },
  "/api/v1/keys": {
    get: {
      tags: ["Token Validation"],
      summary: "List registered signing keys for a domain",
      description:
        "Lists all signing keys (ACTIVE, ROTATING, REVOKED) registered for the specified domain. Authenticated with `Authorization: Bearer <DAYWALKER_API_KEY>`.",
      security: [{ BearerAuth: [] }],
      parameters: [
        {
          name: "domain",
          in: "query",
          required: true,
          schema: { type: "string" },
          description: "Domain name to filter keys by",
          example: "api.myservice.com",
        },
      ],
      responses: {
        "200": {
          description: "List of signing keys for the domain",
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  keys: {
                    type: "array",
                    items: { $ref: "#/components/schemas/SigningKeyRecord" },
                  },
                },
              },
            },
          },
        },
        "400": { description: "Missing or invalid domain parameter" },
        "401": { description: "Missing or invalid API key" },
        "403": { description: "Domain not on API key allowlist" },
      },
    },
  },
  "/api/v1/keys/{keyId}": {
    delete: {
      tags: ["Token Validation"],
      summary: "Revoke a signing key and terminate its active OAuth sessions",
      description:
        "Immediately revokes a signing key and revokes all active OAuth refresh token families / sessions bound to it. Authenticated with `Authorization: Bearer <DAYWALKER_API_KEY>`.",
      security: [{ BearerAuth: [] }],
      parameters: [
        {
          name: "keyId",
          in: "path",
          required: true,
          schema: { type: "string" },
          description: "Key identifier to revoke",
          example: "key_ed25519_2026_10",
        },
      ],
      responses: {
        "200": {
          description: "Signing key revoked successfully",
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  success: { type: "boolean", example: true },
                  message: { type: "string", example: "Signing key 'key_ed25519_2026_10' revoked successfully" },
                },
              },
            },
          },
        },
        "400": { description: "Missing or invalid keyId parameter" },
        "401": { description: "Missing or invalid API key" },
        "403": { description: "Domain not on API key allowlist" },
        "404": { description: "Signing key not found" },
      },
    },
  },
  "/api/v1/keys/register": {
    post: {
      tags: ["Token Validation"],
      summary: "Register Ed25519 public key for domain signing (RFC 9421)",
      description:
        "Publishes an Ed25519 public key (JWK) for a domain to enable cryptographic RFC 9421 HTTP Message Signature verification. Authenticated with `Authorization: Bearer <DAYWALKER_API_KEY>`.",
      security: [{ BearerAuth: [] }],
      requestBody: {
        required: true,
        content: {
          "application/json": { schema: { $ref: "#/components/schemas/SigningKeyRegistrationRequest" } },
        },
      },
      responses: {
        "200": {
          description: "Key already registered with identical public key and domain (idempotent re-registration)",
          content: { "application/json": { schema: { $ref: "#/components/schemas/SigningKeyRecord" } } },
        },
        "201": {
          description: "Public key registered successfully",
          content: { "application/json": { schema: { $ref: "#/components/schemas/SigningKeyRecord" } } },
        },
        "400": { description: "Invalid key format, invalid instanceId, or invalid expiration parameters supplied" },
        "401": { description: "Missing or invalid API key" },
        "403": { description: "Domain not on API key allowlist" },
        "409": { description: "Key limit reached (KEY_LIMIT_REACHED) or keyId conflict with different public key (KEY_ID_CONFLICT)" },
      },
    },
  },
  "/api/v1/oauth/token": {
    post: {
      tags: ["Token Validation"],
      summary: "OAuth 2.0 token endpoint: client credentials and refresh",
      description:
        "`grant_type=client_credentials` exchanges the client's credentials (its API key as Bearer plus an RFC 9421 signature from its registered Ed25519 key, from an allowlisted domain/IP) for a short-lived EdDSA access token JWT that lists every service the credentials cover (`services` claim, also set as `aud`) and a rotating refresh token. One set of credentials serves all of a client's services (e.g. gigpulse and devpulse). `grant_type=refresh_token` needs no signature: it returns a new access token and a new refresh token, and ends with the session when the API key or signing key is revoked, the allowlist stops matching, a used refresh token is replayed, or after 30 days. Send JSON or `application/x-www-form-urlencoded`. Access tokens are verified locally against the JWKS, or passed to `POST /api/v1/tokens/validate` as `Authorization: Bearer`.",
      parameters: [
        ...SIGNATURE_HEADER_PARAMS,
        {
          name: "DPoP",
          in: "header",
          required: true,
          schema: { type: "string" },
          description:
            "DPoP proof JWT (REQUIRED). (RFC 9449; `typ: dpop+jwt`, EdDSA or ES256, public key in `jwk`, claims `htm`, `htu`, `iat`, `jti`). Binds the issued tokens to that key (`cnf.jkt`, `token_type: DPoP`). Required on refresh when the session is bound (same key). Errors: 400 invalid_dpop_proof.",
        },
      ],
      requestBody: {
        required: true,
        content: {
          "application/json": { schema: { $ref: "#/components/schemas/OAuthTokenRequest" } },
          "application/x-www-form-urlencoded": { schema: { $ref: "#/components/schemas/OAuthTokenRequest" } },
        },
      },
      responses: {
        "200": {
          description: "Access and refresh tokens issued",
          content: { "application/json": { schema: { $ref: "#/components/schemas/OAuthTokenResponse" } } },
        },
        "400": { description: "`invalid_request`, `unsupported_grant_type`, `invalid_scope` (malformed), or `invalid_grant` (refresh token invalid, used, expired or revoked)" },
        "401": { description: "`invalid_client`: missing or invalid RFC 9421 signature or API key (see `code`)" },
        "403": { description: "`access_denied` (allowlist mismatch DOMAIN_MISMATCH, or no service active SERVICE_INACTIVE) or `invalid_scope` (SERVICE_NOT_GRANTED)" },
      },
    },
  },
  "/api/v1/oauth/introspect": {
    post: {
      tags: ["Authentication"],
      summary: "OAuth 2.0 token introspection (RFC 7662)",
      description:
        "Reports whether an access or refresh token this service issued is still live. Local JWKS verification cannot see revocation: an access token stays cryptographically valid for its whole TTL after its session is revoked, so a resource server that needs revocation to take effect immediately asks here. Authenticate as any client, either with a DPoP access token (`Authorization: DPoP <token>` plus a `DPoP` proof) or with an RFC 9421 signed request carrying the API key as Bearer. Unknown, expired, rotated-out and revoked tokens all return the bare `{ \"active\": false }` and nothing else.",
      security: [{ DPoPAuth: [] }, { BearerAuth: [] }],
      parameters: [...SIGNATURE_HEADER_PARAMS],
      requestBody: {
        required: true,
        content: {
          "application/json": { schema: { $ref: "#/components/schemas/OAuthIntrospectionRequest" } },
          "application/x-www-form-urlencoded": { schema: { $ref: "#/components/schemas/OAuthIntrospectionRequest" } },
        },
      },
      responses: {
        "200": {
          description: "Introspection result. `active: false` is returned for any token that is not live.",
          content: { "application/json": { schema: { $ref: "#/components/schemas/OAuthIntrospectionResponse" } } },
        },
        "400": { description: "`invalid_request`: body is not JSON or form-encoded, or `token` is missing" },
        "401": { description: "`invalid_client`: no caller proof, or an invalid access token, DPoP proof or signature" },
        "429": { description: "`rate_limit_exceeded`: too many introspection calls from this caller" },
      },
    },
  },
  "/api/v1/oauth/revoke": {
    post: {
      tags: ["Authentication"],
      summary: "OAuth 2.0 token revocation (RFC 7009)",
      description:
        "Revokes the session (refresh token family) the presented token belongs to, which immediately kills its refresh token and every access token issued from it. A client can only revoke a session issued to its own signing key. Per RFC 7009 §2.2 the response is always 200 with an empty body — for valid tokens, unknown tokens and someone else's tokens alike — so the endpoint reveals nothing. Authenticate with a DPoP access token or an RFC 9421 signed request.",
      security: [{ DPoPAuth: [] }, { BearerAuth: [] }],
      parameters: [...SIGNATURE_HEADER_PARAMS],
      requestBody: {
        required: true,
        content: {
          "application/json": { schema: { $ref: "#/components/schemas/OAuthRevocationRequest" } },
          "application/x-www-form-urlencoded": { schema: { $ref: "#/components/schemas/OAuthRevocationRequest" } },
        },
      },
      responses: {
        "200": { description: "Empty body. Returned whether or not the token existed." },
        "400": { description: "`invalid_request`: body is not JSON or form-encoded, or `token` is missing" },
        "401": { description: "`invalid_client`: no caller proof, or an invalid access token, DPoP proof or signature" },
        "429": { description: "`rate_limit_exceeded`: too many revocation calls from this caller" },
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
  "/api/v1/services/{id}": {
    get: {
      tags: ["Service Catalog"],
      summary: "Get service details by ID",
      security: [{ BearerAuth: [] }, { ApiKeyAuth: [] }],
      parameters: [
        { name: "id", in: "path", required: true, schema: { type: "string" } },
      ],
      responses: {
        "200": {
          description: "Service details",
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  success: { type: "boolean", example: true },
                  service: { $ref: "#/components/schemas/Service" },
                },
              },
            },
          },
        },
        "404": { description: "Service not found or hidden" },
      },
    },
  },
  "/api/v1/services/{slug}/bundle": {
    post: {
      tags: ["Service Catalog"],
      summary: "Fetch encrypted sealed config bundle for a service",
      description:
        "Returns an AES-256-GCM encrypted JSON config bundle sealed under the derived hourly licenseKey for the calling client credentials and service. Requires DPoP access token or signed RFC 9421 request covering the service.",
      parameters: [
        { name: "slug", in: "path", required: true, schema: { type: "string" }, description: "Service slug", example: "fast-geo-ip" },
      ],
      responses: {
        "200": {
          description: "Sealed config bundle returned",
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  serviceSlug: { type: "string", example: "fast-geo-ip" },
                  bundle: {
                    type: "object",
                    properties: {
                      iv: { type: "string", description: "Base64 AES-GCM IV" },
                      tag: { type: "string", description: "Base64 AES-GCM auth tag" },
                      ciphertext: { type: "string", description: "Base64 ciphertext" },
                    },
                  },
                  issuedAt: { type: "string", format: "date-time" },
                  expiresAt: { type: "string", format: "date-time" },
                },
              },
            },
          },
        },
        "401": { description: "Unauthorized (invalid or missing credentials)" },
        "403": { description: "Forbidden (service revoked/suspended, or caller not granted)" },
        "404": { description: "Service not found" },
      },
    },
  },
  "/api/v1/tiers": {
    get: {
      tags: ["Billing Tiers"],
      summary: "List all active billing tiers",
      security: [{ BearerAuth: [] }, { ApiKeyAuth: [] }],
      responses: {
        "200": {
          description: "List of billing tiers",
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  tiers: { type: "array", items: { $ref: "#/components/schemas/Tier" } },
                },
              },
            },
          },
        },
      },
    },
  },
  "/api/v1/billing/checkout": {
    post: {
      tags: ["Billing"],
      summary: "Create Stripe checkout session or switch tier",
      security: [{ BearerAuth: [] }],
      requestBody: {
        required: true,
        content: {
          "application/json": { schema: { $ref: "#/components/schemas/BillingCheckoutRequest" } },
        },
      },
      responses: {
        "200": {
          description: "Stripe checkout session created or free tier activated",
          content: { "application/json": { schema: { $ref: "#/components/schemas/BillingCheckoutResponse" } } },
        },
        "400": { description: "Invalid tier or deactivated item" },
        "404": { description: "Tier or service not found" },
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
  "/api/v1/entitlements": {
    get: {
      tags: ["Entitlements"],
      summary: "List service entitlements for the authenticated user",
      description: "Returns all services the user is entitled to. For standard users, only live services are listed. Admins can filter by ?userId=<userId>.",
      security: [{ BearerAuth: [] }, { ApiKeyAuth: [] }],
      parameters: [
        { name: "userId", in: "query", schema: { type: "string" }, description: "Target user ID (Admin only)" },
      ],
      responses: {
        "200": {
          description: "List of entitlements",
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  success: { type: "boolean", example: true },
                  entitlements: {
                    type: "array",
                    items: {
                      type: "object",
                      properties: {
                        id: { type: "string", example: "ent_abc123" },
                        userId: { type: "string", example: "usr_abc123" },
                        serviceId: { type: "string", example: "srv_abc123" },
                        createdAt: { type: "string", format: "date-time" },
                        service: { $ref: "#/components/schemas/Service" },
                      },
                    },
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

const adminPaths = {
  ...userPaths,
  "/api/v1/admin/revoke": {
    post: {
      tags: ["Administration"],
      summary: "Revoke a service, key, token, or domain (Admin only)",
      security: [{ BearerAuth: [] }],
      requestBody: {
        required: true,
        content: {
          "application/json": {
            schema: {
              type: "object",
              required: ["type", "target"],
              properties: {
                type: { type: "string", enum: ["service", "key", "token", "domain"], example: "service" },
                target: { type: "string", example: "fast-geo-ip", description: "Service slug/id, keyId, tokenId/hash, or domain" },
                reason: { type: "string", example: "Compromised credential", nullable: true },
              },
            },
          },
        },
      },
      responses: {
        "200": { description: "Revocation processed and active sessions invalidated" },
        "400": { description: "Invalid revocation type or parameters" },
        "403": { description: "Forbidden (Admin permission required)" },
        "404": { description: "Target entity not found" },
      },
    },
  },
  "/api/v1/admin/services/{id}/rotate-secret": {
    post: {
      tags: ["Administration"],
      summary: "Rotate encrypted service secret (Admin only)",
      security: [{ BearerAuth: [] }],
      parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
      responses: {
        "200": { description: "Service secret rotated successfully" },
        "403": { description: "Forbidden" },
        "404": { description: "Service not found" },
      },
    },
  },
  "/api/v1/admin/services/{id}/status": {
    post: {
      tags: ["Administration"],
      summary: "Update service lifecycle status (ACTIVE, SUSPENDED, REVOKED) (Admin only)",
      security: [{ BearerAuth: [] }],
      parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
      requestBody: {
        required: true,
        content: {
          "application/json": {
            schema: {
              type: "object",
              required: ["status"],
              properties: {
                status: { type: "string", enum: ["ACTIVE", "SUSPENDED", "REVOKED"], example: "SUSPENDED" },
                reason: { type: "string", nullable: true, example: "Temporary suspension for audit" },
              },
            },
          },
        },
      },
      responses: {
        "200": { description: "Status updated successfully" },
        "400": { description: "Invalid status value" },
        "404": { description: "Service not found" },
      },
    },
  },
  "/api/v1/entitlements": {
    get: userPaths["/api/v1/entitlements"].get,
    post: {
      tags: ["Entitlements"],
      summary: "Grant service entitlement to a user (Admin only)",
      security: [{ BearerAuth: [] }, { ClientIdAuth: [], ClientSecretAuth: [] }],
      requestBody: {
        required: true,
        content: {
          "application/json": {
            schema: {
              type: "object",
              required: ["userId", "serviceId"],
              properties: {
                userId: { type: "string", example: "usr_123" },
                serviceId: { type: "string", example: "srv_123" },
              },
            },
          },
        },
      },
      responses: {
        "201": { description: "Entitlement granted successfully" },
        "400": { description: "Missing userId or serviceId" },
        "404": { description: "Service not found" },
      },
    },
    delete: {
      tags: ["Entitlements"],
      summary: "Revoke service entitlement from a user (Admin only)",
      security: [{ BearerAuth: [] }, { ClientIdAuth: [], ClientSecretAuth: [] }],
      parameters: [
        { name: "userId", in: "query", schema: { type: "string" }, description: "User ID" },
        { name: "serviceId", in: "query", schema: { type: "string" }, description: "Service ID" },
      ],
      requestBody: {
        required: false,
        content: {
          "application/json": {
            schema: {
              type: "object",
              properties: {
                userId: { type: "string", example: "usr_123" },
                serviceId: { type: "string", example: "srv_123" },
              },
            },
          },
        },
      },
      responses: {
        "200": { description: "Entitlement revoked successfully" },
        "400": { description: "Missing userId or serviceId" },
      },
    },
  },
  "/api/v1/services": {
    get: userPaths["/api/v1/services"].get,
    post: {
      tags: ["Service Catalog"],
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
                name: { type: "string", example: "Custom Geolocation Microservice" },
                slug: { type: "string", example: "custom-geo" },
                description: { type: "string", example: "High-accuracy geolocation lookup service" },
                rateLimitPerMinute: { type: "integer", example: 120 },
                rateLimitPerHour: { type: "integer", example: 3000 },
                maxTokensPerUser: { type: "integer", example: 5 },
                isExclusiveTier: { type: "boolean", example: false },
                isActive: { type: "boolean", example: true },
                status: {
                  type: "string",
                  enum: ["ACTIVE", "INACTIVE", "ARCHIVED", "DRAFT", "TESTING"],
                  default: "ACTIVE",
                },
                tierIds: { type: "array", items: { type: "string" }, example: ["tier_pro"] },
              },
            },
          },
        },
      },
      responses: { "201": { description: "Service created" }, "400": { description: "Invalid parameters or slug taken" } },
    },
  },
  "/api/v1/services/{id}": {
    get: userPaths["/api/v1/services/{id}"].get,
    patch: {
      tags: ["Service Catalog"],
      summary: "Update service details, rate limits, status and tier entitlement (Admin only)",
      security: [{ BearerAuth: [] }, { ClientIdAuth: [], ClientSecretAuth: [] }],
      parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
      requestBody: {
        required: true,
        content: {
          "application/json": {
            schema: {
              type: "object",
              properties: {
                name: { type: "string", example: "Updated Service Name" },
                description: { type: "string" },
                rateLimitPerMinute: { type: "integer" },
                rateLimitPerHour: { type: "integer" },
                maxTokensPerUser: { type: "integer" },
                isExclusiveTier: { type: "boolean" },
                isActive: { type: "boolean" },
                status: { type: "string", enum: ["ACTIVE", "INACTIVE", "ARCHIVED", "DRAFT", "TESTING"] },
                tierIds: { type: "array", items: { type: "string" } },
              },
            },
          },
        },
      },
      responses: { "200": { description: "Service updated" }, "404": { description: "Service not found" } },
    },
    delete: {
      tags: ["Service Catalog"],
      summary: "Delete / archive service (Admin only)",
      security: [{ BearerAuth: [] }, { ClientIdAuth: [], ClientSecretAuth: [] }],
      parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
      responses: { "200": { description: "Service deleted" }, "404": { description: "Service not found" } },
    },
  },
  "/api/v1/tiers": {
    get: userPaths["/api/v1/tiers"].get,
    post: {
      tags: ["Billing Tiers"],
      summary: "Create a new billing tier (Admin only)",
      security: [{ BearerAuth: [] }, { ClientIdAuth: [], ClientSecretAuth: [] }],
      requestBody: {
        required: true,
        content: {
          "application/json": {
            schema: {
              type: "object",
              required: ["name", "slug", "price"],
              properties: {
                name: { type: "string", example: "Enterprise Tier" },
                slug: { type: "string", example: "enterprise" },
                description: { type: "string", example: "Custom high-volume enterprise tier" },
                price: { type: "number", example: 99 },
                billingFrequency: { type: "string", enum: ["FREE", "MONTHLY", "YEARLY", "ONE_TIME"], default: "MONTHLY" },
                rateLimitPerMinute: { type: "integer", example: 600 },
                rateLimitPerHour: { type: "integer", example: 10000 },
                maxTokensPerUser: { type: "integer", example: 25 },
                isDefault: { type: "boolean", default: false },
              },
            },
          },
        },
      },
      responses: { "201": { description: "Tier created" }, "400": { description: "Invalid parameters or slug taken" } },
    },
  },
  "/api/v1/tiers/{id}": {
    get: {
      tags: ["Billing Tiers"],
      summary: "Get tier details (Admin only)",
      security: [{ BearerAuth: [] }, { ClientIdAuth: [], ClientSecretAuth: [] }],
      parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
      responses: { "200": { description: "Tier details" }, "404": { description: "Tier not found" } },
    },
    patch: {
      tags: ["Billing Tiers"],
      summary: "Update tier (Admin only)",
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
                description: { type: "string" },
                price: { type: "number" },
                billingFrequency: { type: "string", enum: ["FREE", "MONTHLY", "YEARLY", "ONE_TIME"] },
                rateLimitPerMinute: { type: "integer" },
                rateLimitPerHour: { type: "integer" },
                maxTokensPerUser: { type: "integer" },
                isDefault: { type: "boolean" },
                isActive: { type: "boolean" },
                isArchived: { type: "boolean" },
              },
            },
          },
        },
      },
      responses: { "200": { description: "Tier updated" }, "404": { description: "Tier not found" } },
    },
    delete: {
      tags: ["Billing Tiers"],
      summary: "Delete tier (Admin only)",
      security: [{ BearerAuth: [] }, { ClientIdAuth: [], ClientSecretAuth: [] }],
      parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
      responses: { "200": { description: "Tier deleted" }, "404": { description: "Tier not found" } },
    },
  },
  "/api/v1/tiers/bulk": {
    post: {
      tags: ["Billing Tiers"],
      summary: "Bulk update service tier assignments (Admin only)",
      security: [{ BearerAuth: [] }, { ClientIdAuth: [], ClientSecretAuth: [] }],
      requestBody: {
        required: true,
        content: {
          "application/json": {
            schema: {
              type: "object",
              required: ["tierId", "serviceIds"],
              properties: {
                tierId: { type: "string", example: "tier_pro" },
                serviceIds: { type: "array", items: { type: "string" }, example: ["srv_1", "srv_2"] },
              },
            },
          },
        },
      },
      responses: { "200": { description: "Bulk update applied" } },
    },
  },
  "/api/v1/admin/users": {
    get: {
      tags: ["Admin Users"],
      summary: "List users (Admin only)",
      security: [{ BearerAuth: [] }, { ClientIdAuth: [], ClientSecretAuth: [] }],
      parameters: [
        { name: "page", in: "query", schema: { type: "integer", default: 1 } },
        { name: "pageSize", in: "query", schema: { type: "integer", default: 25 } },
        { name: "role", in: "query", schema: { type: "string", enum: ["ADMIN", "USER"] } },
        { name: "search", in: "query", schema: { type: "string" } },
      ],
      responses: { "200": { description: "List of users" } },
    },
    post: {
      tags: ["Admin Users"],
      summary: "Create new user with assigned role and tier (Admin only)",
      security: [{ BearerAuth: [] }, { ClientIdAuth: [], ClientSecretAuth: [] }],
      requestBody: {
        required: true,
        content: {
          "application/json": {
            schema: {
              type: "object",
              required: ["email", "password"],
              properties: {
                email: { type: "string", format: "email", example: "newuser@example.com" },
                password: { type: "string", format: "password", example: "SecurePassword123!" },
                name: { type: "string", example: "John Smith" },
                role: { type: "string", enum: ["ADMIN", "USER"], default: "USER" },
                tierId: { type: "string", example: "tier_free" },
              },
            },
          },
        },
      },
      responses: { "201": { description: "User created" }, "400": { description: "Invalid payload or password" } },
    },
  },
  "/api/v1/admin/users/{id}": {
    get: {
      tags: ["Admin Users"],
      summary: "Get user details (Admin only)",
      security: [{ BearerAuth: [] }, { ClientIdAuth: [], ClientSecretAuth: [] }],
      parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
      responses: { "200": { description: "User details" }, "404": { description: "User not found" } },
    },
    patch: {
      tags: ["Admin Users"],
      summary: "Update user role, tier, and status (Admin only)",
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
                email: { type: "string", format: "email" },
                role: { type: "string", enum: ["ADMIN", "USER"] },
                tierId: { type: "string" },
                password: { type: "string", format: "password" },
              },
            },
          },
        },
      },
      responses: { "200": { description: "User updated" }, "404": { description: "User not found" } },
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
    delete: {
      tags: ["Admin Users"],
      summary: "Delete user account (Admin only)",
      security: [{ BearerAuth: [] }, { ClientIdAuth: [], ClientSecretAuth: [] }],
      parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
      responses: { "200": { description: "User deleted" }, "403": { description: "Cannot delete own admin account" } },
    },
  },
  "/api/v1/admin/users/{id}/details": {
    get: {
      tags: ["Admin Users"],
      summary: "Get full user details with entitlements and tokens (Admin only)",
      security: [{ BearerAuth: [] }, { ClientIdAuth: [], ClientSecretAuth: [] }],
      parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
      responses: { "200": { description: "User details with tokens and entitlements" }, "404": { description: "User not found" } },
    },
  },
  "/api/v1/admin/users/{id}/invite": {
    post: {
      tags: ["Admin Users"],
      summary: "Send invite or password reset email to user (Admin only)",
      security: [{ BearerAuth: [] }, { ClientIdAuth: [], ClientSecretAuth: [] }],
      parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
      requestBody: {
        required: false,
        content: {
          "application/json": {
            schema: {
              type: "object",
              properties: {
                type: { type: "string", enum: ["invite", "reset"], default: "invite" },
              },
            },
          },
        },
      },
      responses: { "200": { description: "Email sent" }, "502": { description: "Email sending failed" } },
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
      requestBody: {
        required: true,
        content: {
          "application/json": {
            schema: {
              type: "object",
              required: ["name"],
              properties: {
                name: { type: "string", example: "CI/CD Deployment Service" },
                description: { type: "string" },
                scopes: { type: "array", items: { type: "string" }, example: ["services:read", "tokens:write"] },
                allowedOrigins: { type: "array", items: { type: "string" } },
                expiresAt: { type: "string", format: "date-time" },
              },
            },
          },
        },
      },
      responses: { "201": { description: "Client credentials generated (Secret returned once)" } },
    },
  },
  "/api/v1/admin/credentials/{id}": {
    get: {
      tags: ["Credentials"],
      summary: "Get client credential details and logs (Admin only)",
      security: [{ BearerAuth: [] }, { ClientIdAuth: [], ClientSecretAuth: [] }],
      parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
      responses: { "200": { description: "Credential details" }, "404": { description: "Credential not found" } },
    },
    patch: {
      tags: ["Credentials"],
      summary: "Update client credential (Admin only)",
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
                description: { type: "string" },
                scopes: { type: "array", items: { type: "string" } },
                allowedOrigins: { type: "array", items: { type: "string" } },
                status: { type: "string", enum: ["ACTIVE", "REVOKED"] },
              },
            },
          },
        },
      },
      responses: { "200": { description: "Credential updated" }, "404": { description: "Credential not found" } },
    },
    delete: {
      tags: ["Credentials"],
      summary: "Revoke client credential (Admin only)",
      security: [{ BearerAuth: [] }, { ClientIdAuth: [], ClientSecretAuth: [] }],
      parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
      responses: { "200": { description: "Credential revoked" }, "404": { description: "Credential not found" } },
    },
  },
  "/api/v1/admin/analytics/overview": {
    get: {
      tags: ["Analytics"],
      summary: "Platform overview metrics (Admin only)",
      security: [{ BearerAuth: [] }, { ClientIdAuth: [], ClientSecretAuth: [] }],
      responses: {
        "200": {
          description: "Summary metrics",
          content: { "application/json": { schema: { $ref: "#/components/schemas/AdminAnalyticsOverview" } } },
        },
      },
    },
  },
  "/api/v1/admin/analytics/credentials": {
    get: {
      tags: ["Analytics"],
      summary: "Client credentials usage analytics (Admin only)",
      security: [{ BearerAuth: [] }, { ClientIdAuth: [], ClientSecretAuth: [] }],
      responses: {
        "200": {
          description: "Credentials analytics",
          content: { "application/json": { schema: { $ref: "#/components/schemas/AdminAnalyticsCredentials" } } },
        },
      },
    },
  },
  "/api/v1/admin/analytics/origins": {
    get: {
      tags: ["Analytics"],
      summary: "Caller origins and traffic metrics (Admin only)",
      security: [{ BearerAuth: [] }, { ClientIdAuth: [], ClientSecretAuth: [] }],
      responses: {
        "200": {
          description: "Origins analytics",
          content: { "application/json": { schema: { $ref: "#/components/schemas/AdminAnalyticsOrigins" } } },
        },
      },
    },
  },
  "/api/v1/admin/audit": {
    get: {
      tags: ["Audit Logs"],
      summary: "List platform audit logs with filtering and pagination (Admin only)",
      security: [{ BearerAuth: [] }, { ClientIdAuth: [], ClientSecretAuth: [] }],
      parameters: [
        { name: "page", in: "query", schema: { type: "integer", default: 1 } },
        { name: "pageSize", in: "query", schema: { type: "integer", default: 25, maximum: 100 } },
        { name: "action", in: "query", schema: { type: "string" } },
        { name: "actor", in: "query", schema: { type: "string" } },
        { name: "from", in: "query", schema: { type: "string", format: "date-time" } },
        { name: "to", in: "query", schema: { type: "string", format: "date-time" } },
      ],
      responses: {
        "200": {
          description: "Paginated audit logs",
          content: { "application/json": { schema: { $ref: "#/components/schemas/AuditLogListResponse" } } },
        },
      },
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
          description: "Integration health status",
          content: { "application/json": { schema: { $ref: "#/components/schemas/StatusResponse" } } },
        },
      },
    },
  },
  "/api/v1/admin/settings": {
    get: {
      tags: ["Admin Settings"],
      summary: "Retrieve payment gateway settings (Admin only)",
      security: [{ BearerAuth: [] }, { ClientIdAuth: [], ClientSecretAuth: [] }],
      responses: {
        "200": {
          description: "System settings",
          content: { "application/json": { schema: { $ref: "#/components/schemas/SystemSettingsResponse" } } },
        },
      },
    },
    post: {
      tags: ["Admin Settings"],
      summary: "Save Stripe payment settings or test connection (Admin only)",
      security: [{ BearerAuth: [] }, { ClientIdAuth: [], ClientSecretAuth: [] }],
      requestBody: {
        required: true,
        content: {
          "application/json": {
            schema: {
              type: "object",
              properties: {
                stripe_publishable_key: { type: "string" },
                stripe_secret_key: { type: "string", format: "password" },
                stripe_webhook_secret: { type: "string", format: "password" },
                stripe_currency: { type: "string", example: "usd" },
                stripe_test_mode: { type: "boolean" },
                action: { type: "string", enum: ["test_connection"] },
              },
            },
          },
        },
      },
      responses: { "200": { description: "Settings saved or connection test succeeded" }, "400": { description: "Invalid settings or test failed" } },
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
  "/api/v1/admin/settings/email": {
    get: {
      tags: ["Admin Settings"],
      summary: "SMTP email settings (Admin only)",
      security: [{ BearerAuth: [] }, { ClientIdAuth: [], ClientSecretAuth: [] }],
      responses: {
        "200": {
          description: "SMTP configuration",
          content: { "application/json": { schema: { $ref: "#/components/schemas/EmailSettingsResponse" } } },
        },
      },
    },
    post: {
      tags: ["Admin Settings"],
      summary: "Save SMTP settings or send test email (Admin only)",
      security: [{ BearerAuth: [] }, { ClientIdAuth: [], ClientSecretAuth: [] }],
      requestBody: {
        required: true,
        content: {
          "application/json": {
            schema: {
              type: "object",
              properties: {
                action: { type: "string", enum: ["test"] },
                to: { type: "string", format: "email" },
                smtp_host: { type: "string" },
                smtp_port: { type: "integer" },
                smtp_secure: { type: "boolean" },
                smtp_user: { type: "string" },
                smtp_password: { type: "string", format: "password" },
                smtp_from_email: { type: "string", format: "email" },
                smtp_from_name: { type: "string" },
              },
            },
          },
        },
      },
      responses: { "200": { description: "Settings saved or test email sent" }, "400": { description: "Invalid configuration" } },
    },
  },
  "/api/v1/admin/settings/retention": {
    get: {
      tags: ["Admin Settings"],
      summary: "Data retention settings (Admin only)",
      security: [{ BearerAuth: [] }, { ClientIdAuth: [], ClientSecretAuth: [] }],
      responses: {
        "200": {
          description: "Data retention settings",
          content: { "application/json": { schema: { $ref: "#/components/schemas/RetentionSettingsResponse" } } },
        },
      },
    },
    post: {
      tags: ["Admin Settings"],
      summary: "Save retention settings or trigger cleanup (Admin only)",
      security: [{ BearerAuth: [] }, { ClientIdAuth: [], ClientSecretAuth: [] }],
      requestBody: {
        required: true,
        content: {
          "application/json": {
            schema: {
              type: "object",
              properties: {
                action: { type: "string", enum: ["prune"] },
                usage_log_retention_days: { type: "integer", minimum: 7, maximum: 365 },
                audit_log_retention_days: { type: "integer", minimum: 30, maximum: 730 },
              },
            },
          },
        },
      },
      responses: { "200": { description: "Settings saved or cleanup completed" }, "400": { description: "Invalid retention limits" } },
    },
  },
  "/api/v1/scopes": {
    get: {
      tags: ["Credentials"],
      summary: "List all available API permission scopes (Admin only)",
      security: [{ BearerAuth: [] }, { ClientIdAuth: [], ClientSecretAuth: [] }],
      responses: {
        "200": {
          description: "List of scopes",
          content: { "application/json": { schema: { $ref: "#/components/schemas/ScopeListResponse" } } },
        },
      },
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
};

export const userOpenApiSpec = {
  openapi: "3.0.3",
  info: {
    title: "Service Authorization & Token API (Developer API Key Documentation)",
    version: "1.0.0",
    description:
      "Public developer API documentation for managing service API tokens, accessing entitled services, verifying token authorization, registering Ed25519 signing keys, obtaining and refreshing client-credentials access tokens, and inspecting personal usage metrics. (Note: Client Credentials and Administration APIs are restricted to Platform Administrators).",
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
      ApiKeyAuth: sharedSecuritySchemes.ApiKeyAuth,
      BearerAuth: sharedSecuritySchemes.BearerAuth,
      DPoPAuth: sharedSecuritySchemes.DPoPAuth,
    },
    schemas: sharedSchemas,
  },
  paths: userPaths,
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
    securitySchemes: sharedSecuritySchemes,
    schemas: sharedSchemas,
  },
  paths: adminPaths,
};

export const openApiSpec = userOpenApiSpec;

export function getUserOpenApiSpec() {
  return userOpenApiSpec;
}

export function getAdminOpenApiSpec() {
  return adminOpenApiSpec;
}
