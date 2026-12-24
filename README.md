<p align="center">
  <img src="public/brand/logo-512.png" alt="Daywalker" width="160">
</p>

<h1 align="center">Service Authorization &amp; Token Validation Platform</h1>

<p align="center">
  <a href="https://auth.daywalker.dev"><b>🌐 Visit auth.daywalker.dev</b></a>
</p>

<p align="center">
  <a href="https://github.com/Shelbyb/daywalker-service-auth/actions/workflows/pull-request.yml"><img alt="CI status" src="https://badge.daywalker.dev/s/github/workflow/status/Shelbyb/daywalker-service-auth/pull-request.yml?style=minimal"></a>
  <a href="#-testing"><img alt="coverage" src="https://badge.daywalker.dev/b/minimal/coverage/%E2%89%A580%25_enforced.svg?c=2ea44f"></a>
  <a href="https://auth.daywalker.dev/status"><img alt="status: stable" src="https://badge.daywalker.dev/s/website/status/https%3A%2F%2Fauth.daywalker.dev%2Fapi%2Fv1%2Fstatus?c=%2C6366f1&style=minimal"></a>
</p>

<p align="center">
  <a href="https://nodejs.org/"><img alt="Node.js" src="https://badge.daywalker.dev/b/gradient/Node.js/26.svg?c=,5fa04e&i=nodedotjs"></a>
  <a href="https://nextjs.org/"><img alt="Next.js" src="https://badge.daywalker.dev/b/gradient/Next.js/16.5.svg?c=,000000&i=nextdotjs"></a>
  <a href="https://react.dev/"><img alt="React" src="https://badge.daywalker.dev/b/gradient/React/19.3.svg?c=,61dafb&i=react"></a>
  <a href="https://www.typescriptlang.org/"><img alt="TypeScript" src="https://badge.daywalker.dev/b/gradient/TypeScript/5.7%2B.svg?c=,3178c6&i=typescript"></a>
  <a href="https://tailwindcss.com/"><img alt="Tailwind CSS" src="https://badge.daywalker.dev/b/gradient/Tailwind_CSS/4.svg?c=,06b6d4&i=tailwindcss"></a>
  <a href="https://www.prisma.io/"><img alt="Prisma" src="https://badge.daywalker.dev/b/gradient/Prisma/6.4%2B.svg?c=,2d3748&i=prisma"></a>
  <a href="https://www.postgresql.org/"><img alt="PostgreSQL" src="https://badge.daywalker.dev/b/gradient/PostgreSQL/16%2B.svg?c=,4169e1&i=postgresql"></a>
  <a href="https://valkey.io/"><img alt="Valkey" src="https://badge.daywalker.dev/b/gradient/Valkey/9.svg?c=,6983ff&i=valkey"></a>
  <a href="https://stripe.com/"><img alt="Stripe" src="https://badge.daywalker.dev/b/gradient/Stripe/Checkout.svg?c=,635bff&i=stripe"></a>
  <a href="./Dockerfile"><img alt="Docker" src="https://badge.daywalker.dev/b/gradient/Docker/ready.svg?c=,2496ed&i=docker"></a>
  <a href="#-api-endpoints-overview"><img alt="OpenAPI" src="https://badge.daywalker.dev/b/gradient/OpenAPI/3.0.svg?c=,6ba539&i=openapiinitiative"></a>
  <a href="https://www.twilio.com/docs/verify"><img alt="Twilio" src="https://badge.daywalker.dev/b/gradient/Twilio/Verify_SMS_2FA.svg?c=,f22f46&i=twilio"></a>
  <a href="https://resend.com/"><img alt="Email" src="https://badge.daywalker.dev/b/gradient/Email/Resend_SMTP.svg?c=,000000&i=resend"></a>
</p>

<p align="center">
  <a href="#-key-features"><b>🚀 Features</b></a>&nbsp;&nbsp;•&nbsp;&nbsp;
  <a href="#-tech-stack"><b>🧱 Tech Stack</b></a>&nbsp;&nbsp;•&nbsp;&nbsp;
  <a href="#quick-start"><b>🛠️ Quick Start</b></a>&nbsp;&nbsp;•&nbsp;&nbsp;
  <a href="#-how-token-validation-works"><b>🔑 Token Validation</b></a>&nbsp;&nbsp;•&nbsp;&nbsp;
  <a href="#-security-model"><b>🔐 Security</b></a>
  <br>
  <a href="#database-migrations"><b>🗄️ Migrations</b></a>&nbsp;&nbsp;•&nbsp;&nbsp;
  <a href="#deploying-to-aws"><b>☁️ Deploying</b></a>&nbsp;&nbsp;•&nbsp;&nbsp;
  <a href="#-testing"><b>🧪 Testing</b></a>&nbsp;&nbsp;•&nbsp;&nbsp;
  <a href="#-documentation"><b>📚 Documentation</b></a>&nbsp;&nbsp;•&nbsp;&nbsp;
  <a href="#-api-endpoints-overview"><b>📡 API Reference</b></a>
</p>

<p align="center">
  <sub>
    <b>Token validation:</b>&nbsp;
    <a href="#request-and-response">Request &amp; response</a>&nbsp;·&nbsp;
    <a href="#whats-checked-in-order">Checks</a>&nbsp;·&nbsp;
    <a href="#rate-limits">Rate limits</a>&nbsp;·&nbsp;
    <a href="#caller-allowlists">Allowlists</a>&nbsp;·&nbsp;
    <a href="#signing-requests-with-the-sdk">Signing requests</a>&nbsp;·&nbsp;
    <a href="#troubleshooting">Troubleshooting</a>
  </sub>
</p>

A multi-tenant API token issuance, entitlement management, validation, and analytics platform built with **Next.js App Router**, **Tailwind CSS**, **Prisma ORM**, **PostgreSQL**, and **Valkey**.

Designed specifically for securing monetized utilities, premium npm packages, and external microservices with sub-25ms validation and per-service, per-minute and per-hour sliding-window rate limiting.

---

## 🚀 Key Features

- **Role-Based Access Control (RBAC):** `ADMIN` (system configuration, rate limits, user entitlements, analytics) and `USER` (token management for entitled services).
- **Service Registry & Entitlements:** Register services with per-minute and per-hour rate limits and token caps. Users cannot issue tokens for services they are not explicitly entitled to.
- **Service Lifecycle Statuses:** `ACTIVE`, `INACTIVE`, `ARCHIVED`, `SUSPENDED` (temporarily disabled, 403 `SERVICE_SUSPENDED`), `REVOKED` (permanently disabled, 403 `SERVICE_REVOKED`), plus two admin-only pre-release statuses: `DRAFT` (hidden from users, never validates) and `TESTING` (hidden from users, validates only admin-owned tokens).
- **Per-Service License Keys & Tamper Resistance:** Successful validations and token grants derive an hourly `licenseKey` via HKDF-SHA256(`serviceSecret`, salt = `serviceSlug` + `keyId` + hourly window index, info = `"daywalker-license-v1"`). Omits `licenseKey` on any validation failure or revoked service.
- **Sealed Config Bundles:** `POST /api/v1/services/:slug/bundle` returns an AES-256-GCM encrypted JSON payload sealed under the derived `licenseKey`. Consumer applications cannot unseal their configuration or run without calling the SDK.
- **Revocation & Audit Logging:** Unified admin revocation endpoint `POST /api/v1/admin/revoke` (and secret rotation `POST /api/v1/admin/services/:id/rotate-secret`) instantly invalidates services, keys, tokens, or domains across the cluster with full audit trails. Clients can retire their own sessions with `POST /api/v1/oauth/revoke` (RFC 7009) and check whether a token is still live with `POST /api/v1/oauth/introspect` (RFC 7662).
- **Cryptographic Token Issuance:** Generates `srv_live_<entropy>` tokens, stored as SHA-256 digests in PostgreSQL, with single-reveal secret modal display.
- **High-Performance Validation API:** `POST /api/v1/tokens/validate` with atomic Valkey sliding-window counters (per minute and per hour), returning validation status, token and owner IDs, and rate-limit metadata. See [How Token Validation Works](#-how-token-validation-works).
- **One Token, Several Services:** A single API token can cover multiple services (e.g. `gigpulse` and `devpulse`), so one set of client credentials and one allowlist of domains/IPs serves them all. Its access token (JWT) lists every service slug the token covers, and no request ever names a service. See [One token, multiple services](#one-token-multiple-services).
- **Caller Allowlists:** Restrict a token to IP addresses, CIDR ranges, domains, or wildcard domains, verified from headers that can't be forged: the connecting IP, Ed25519 domain-signed requests, or DNS.
- **Self-Service Signup:** Admin-toggleable public signup with email verification. Service-specific signup links (`/signup?service=<slug>`) grant that service to the new account.
- **Outage Resilience:** Seamless in-memory fallback for token caching and sliding windows if Valkey or PostgreSQL connections undergo maintenance or restart.
- **Admin Analytics Dashboard:** Aggregate validation throughput across 24h, 7d, 30d, and all-time windows with visual trend charts, most popular service detection, error/rate-limit hit rates, and token usage frequency leaderboards.
- **System Status Page:** Admin-only live health of PostgreSQL, Valkey, Stripe, SMTP (Resend), and Twilio, at **Admin → System Status**. A coarse public version (`operational` / `degraded` / `down` per component) is served unauthenticated from `GET /api/v1/status` and rendered at `/status`.
- **Public OpenAPI 3.0 / Swagger UI:** Thirteen user guides at `/docs` and interactive Swagger UI at `/docs/api` (raw spec at `/api/docs`). See [Documentation](#-documentation).
- **Stripe Billing:** Self-service tier upgrades through Stripe Checkout (subscriptions or one-time), with access granted only after a signature-verified Stripe webhook confirms payment, and downgrades when subscriptions end.
- **Billing Webhook Provisioning:** `POST /api/v1/webhooks/provision` (shared-secret authenticated) for other checkout platforms to grant and revoke entitlements.
- **Account Security:** Two-factor authentication by authenticator app (TOTP) or SMS (Twilio Verify) with shared recovery codes, password reset by email, email invites, revocable sessions ("sign out everywhere"), login rate limiting, and a full audit log.
- **Provider-agnostic Email:** SMTP settings (host, port, TLS, credentials, sender) stored encrypted in the database and managed by admins — switch providers without code changes.
- **Data Retention:** Usage and audit logs are pruned automatically on admin-configurable schedules.

---

## 🧱 Tech Stack

| Layer | Technology | Purpose |
|---|---|---|
| Runtime | [Node.js](https://nodejs.org/) 26 | Pinned via `.nvmrc`, `.node-version`, `engines.node = 26.x`, and the Docker image |
| Framework | [Next.js](https://nextjs.org/) 16.5.3 (App Router) | UI pages, API route handlers, middleware, standalone server output |
| UI | [React](https://react.dev/) 19.3.1, [Tailwind CSS](https://tailwindcss.com/) ^4.0.9, [Font Awesome](https://fontawesome.com/) icons | Dashboard and admin console |
| State | [Zustand](https://zustand-demo.pmnd.rs/) | Client-side dashboard and settings state |
| Language | [TypeScript](https://www.typescriptlang.org/) ^5.7.3 (strict) | End-to-end type safety |
| Database | [PostgreSQL](https://www.postgresql.org/) 16+ | Users, tiers, services, tokens, usage and audit logs |
| ORM & Migrations | [Prisma](https://www.prisma.io/) ^6.4.1 | Typed queries and versioned migrations (`prisma migrate`) |
| Cache & Rate Limiting | [Valkey](https://valkey.io/) 9 via [iovalkey](https://github.com/valkey-io/iovalkey) ^0.4.0 | Sliding-window rate limits and signature nonces (in-memory fallback if Valkey is down) |
| Authentication | [jose](https://github.com/panva/jose) ^5.9.6 (JWT), [bcryptjs](https://github.com/dcodeIO/bcrypt.js), built-in RFC 6238 TOTP, [qrcode](https://github.com/soldair/node-qrcode) | Sessions, password hashing, two-factor enrollment |
| SMS | [Twilio Verify](https://www.twilio.com/docs/verify) (REST over `fetch`, no SDK) | SMS two-factor codes |
| Payments | [Stripe](https://stripe.com/) (`stripe` ^23.0.0) | Checkout sessions, subscriptions, signed webhooks |
| Email | [Nodemailer](https://nodemailer.com/) ^10.0.13 over SMTP | Invites, verification, and password resets via any SMTP provider (e.g. Resend) |
| API Docs | [Swagger UI](https://swagger.io/tools/swagger-ui/) (`swagger-ui-react`) | User guides at `/docs` and interactive OpenAPI 3.0 docs at `/docs/api` |
| Linting | [ESLint](https://eslint.org/) 9.39.5 (`eslint-config-next`) | `npm run lint` |
| Testing | Node.js test runner + [tsx](https://tsx.is/) | Unit, integration, and end-to-end tests against a dedicated test database |
| Deployment | Docker (multi-stage, non-root), AWS (ECS Fargate, RDS PostgreSQL, ElastiCache Valkey, CloudFront) | Production hosting, health checks, migrations on boot |

---

<a name="quick-start"></a>

## 🛠️ Quick Start

New to the project? [docs/getting-started.md](docs/getting-started.md) walks through the same steps with the checks and troubleshooting. The short version:

### Requirements
- **Node.js 26** — pinned in `.nvmrc`, `.node-version`, `package.json` `engines`, and the `Dockerfile`. `.npmrc` sets `engine-strict`, so `npm install` fails on other versions. Run `nvm use` (or `fnm use`) in the project directory.
- Docker (for local PostgreSQL & Valkey, and for the production image)

### 1. Install Dependencies
```bash
nvm use
npm install
```

### 2. Environment Setup
```bash
cp .env.example .env
# then set JWT_SECRET and WEBHOOK_SECRET (openssl rand -base64 48)
```

### 3. Spin Up PostgreSQL & Valkey
```bash
docker compose up -d
```

### 4. Apply Migrations & Create an Admin
```bash
npm run db:deploy
npm run admin:create -- --email you@example.com --name "Your Name"
```
`admin:create` prompts for the password (hidden input) or reads `ADMIN_PASSWORD` from the environment. If the account exists it is promoted to `ADMIN` and its password reset.

### 5. (Optional) Load Demo Data
Seeding never runs automatically. To load sample tiers, services, users, and client credentials into a **development** database:
```bash
npm run db:seed
```
The demo data includes accounts and a wildcard client credential with publicly known secrets, so the seed refuses to run when `NODE_ENV=production`.

### 6. Start Development Server
```bash
npm run dev
```
Open [https://localhost:3000](https://localhost:3000) in your browser. Users manage their name, password, two-factor authentication, and sessions from **Account** (click your name in the navbar).

### 7. Configure Email
Invites, email verification, and password resets need SMTP. As an admin, open **Settings → Email (SMTP)**, enter your provider's details, and click **Test**. Example for [Resend](https://resend.com):

| Field | Value |
|---|---|
| Host | `smtp.resend.com` |
| Port | `2465` with **Implicit TLS** on (or `587` with it off) |
| Username | `resend` |
| Password | your Resend API key |
| From email | an address on a domain you've verified in Resend |

### 8. (Optional) Signup and SMS Two-Factor
- **Public signup** is off by default. Turn it on under **Settings → Public Signup**. New accounts land on the default tier and can't sign in until they click the emailed verification link.
- **SMS two-factor** needs a [Twilio Verify](https://www.twilio.com/docs/verify) service. Enter the Account SID, Auth Token, and Verify Service SID under **Settings → SMS Two-Factor (Twilio Verify)**, click **Test**, then enable it. Users can then add SMS under **Account → Two-Factor Authentication**.

---

## 🔑 How Token Validation Works

Downstream services (npm packages, microservices, and backend APIs) call `POST /api/v1/tokens/validate` to verify incoming caller API tokens before processing requests. The token itself acts as the primary credential, and caller identity/provenance is cryptographically asserted through headers.

### Request and response

A downstream service receives an incoming API token from a user (e.g. in the `x-api-token` header) and verifies it against Daywalker:

```bash
curl -X POST https://auth.daywalker.dev/api/v1/tokens/validate \
  -H "Content-Type: application/json" \
  -H "Authorization: DPoP $ACCESS_TOKEN" \
  -H "DPoP: $DPOP_PROOF" \
  -d '{"token": "srv_live_…"}'
```

The request body carries **only** `token` (the user's token). **No service slug is sent**: the calling client is identified by its client credentials (`Authorization: DPoP <access_token>` plus a DPoP proof, from the [token endpoint](#client-credentials-flow), or a per-request RFC 9421 signature), and the service served is the first one that both the validated token and the client's grant cover. Caller provenance (access token, domain signatures, IP, or DNS) is communicated strictly through **headers**.

A successful response (`200 OK`):

```json
{
  "valid": true,
  "serviceSlug": "my-service",
  "tokenId": "cm…",
  "tenantId": "cm…",
  "tokenName": "Production backend",
  "userId": "cm…",
  "rateLimit": { "limit": 60, "remaining": 59, "reset": 1791561867 },
  "rateLimitHourly": { "limit": 1000, "remaining": 999, "reset": 1791565407 }
}
```

`serviceSlug` is the service this call was served and rate limited as. A token that covers several services also returns them all as `"services": ["my-service", "other-service"]` (a single-service token returns just its own slug). Rate limits are counted per token **per service**.

A rejected response (e.g. `429 Too Many Requests` or `401 Unauthorized` / `403 Forbidden`):

```json
{
  "valid": false,
  "error": "RATE_LIMITED",
  "message": "Rate limit of 60 req/min exceeded for service 'my-service'",
  "retryAfter": 12,
  "rateLimit": { "limit": 60, "remaining": 0, "reset": 1791561879 },
  "rateLimitHourly": { "limit": 1000, "remaining": 850, "reset": 1791565407 }
}
```

`rateLimit` is the per-minute window and `rateLimitHourly` the per-hour window; `reset` is when `remaining` next increments (Unix seconds). Standard headers are returned with every response: `X-RateLimit-Limit` / `-Remaining` / `-Reset` (per minute), `X-RateLimit-Hourly-Limit` / `-Remaining` / `-Reset` (per hour), `RateLimit-*` (IETF draft), and `X-Response-Time`. Calls against a `TESTING` service also return `"stage": "testing"` and `X-Service-Stage: testing`.

### What's checked, in order

The first check that fails determines the response code and error payload:

| # | Check | Failure Code & Description |
|---|---|---|
| 1 | `token` is present in the JSON body | `400 INVALID_REQUEST` |
| 2 | Token starts with `srv_live_` and meets minimum length (≥ 40 chars) | `401 INVALID_TOKEN` (Invalid token format) |
| 3 | Token SHA-256 hash exists in database | `401 INVALID_TOKEN` (Invalid or nonexistent API token) |
| 4 | Token status is `ACTIVE` (not revoked) | `401 REVOKED` (Token has been revoked) |
| 5 | Token hasn't passed `expiresAt` | `401 EXPIRED` (API token has expired) |
| 6 | Caller's credentials are valid, if sent: access token not expired and its API key and signing key still active, or the request signature verifies | `401 ACCESS_TOKEN_EXPIRED` / `INVALID_ACCESS_TOKEN` / `INVALID_API_KEY`, or `401` / `400` (Signature error) |
| 6b | The domain the caller proved has not been revoked platform-wide | `403 DOMAIN_REVOKED` |
| 7 | Caller matches token's allowlist (IP, CIDR, or the domain proven by the access token / RFC 9421 signature) | `403 DOMAIN_MISMATCH` |
| 7b | Token and the caller's grant share a service (its primary service or one of its additional services) | `403 SERVICE_NOT_GRANTED` |
| 7c | The resolved service is neither `REVOKED` nor `SUSPENDED` | `403 SERVICE_REVOKED` / `403 SERVICE_SUSPENDED` |
| 8 | Service lifecycle is not `DRAFT`; if `TESTING`, token owner is an `ADMIN`; for an additional service, the owner is still entitled to it | `403 Forbidden` / `403 INVALID_TOKEN` |
| 9 | Service is active (`isActive: true` and not `ARCHIVED`) | `403 Forbidden` (Service is currently inactive) |
| 10 | Sliding-window rate limits (per minute **and** per hour) have capacity | `429 RATE_LIMITED` with `Retry-After` header |

Steps 6–10 are logged asynchronously to the token's usage telemetry (status code, IP, user agent, caller origin) for analytics. Every code is listed with its fix in the error code reference at `/docs/error-codes`.

### Rate limits

Each token gets two sliding windows per service, evaluated atomically in Valkey:

| Window | Limit Source | Fallbacks |
|---|---|---|
| Per minute | Service `rateLimitPerMinute` | Owner's tier limit, then 60 req/min |
| Per hour | Service `rateLimitPerHour` | Owner's tier limit, then 1,000 req/hour |

- A request consumes capacity **only if both windows allow it**, preventing failed per-minute retries from draining hourly quotas.
- A `429` error specifies which window was exceeded and includes remaining quota metadata in both headers and JSON body.
- `Retry-After` indicates exact seconds until the earliest request expires from the active window.
- In-memory fallback maintains identical sliding-window rules if Valkey is unreachable.

Both windows apply to every validation call, whichever credential the caller presents. Client credentials (`X-Client-Id` / `X-Client-Secret`) authenticate the management API instead of a user session; they do not lift a token's validation rate limits.

### Caller allowlists

A token with an empty allowlist accepts calls from any verified source. Otherwise, each allowlist rule can be:

| Entry | Example | Validation Requirement |
|---|---|---|
| IP address | `203.0.113.7`, `2001:db8::1` | Connecting IP equals the address |
| CIDR range | `198.51.100.0/24`, `2001:db8::/32` | Connecting IP is within subnet range |
| Domain | `api.myapp.com` | Caller proves domain ownership (Ed25519 signature or DNS) |
| Wildcard | `*.myapp.com` | Caller proves subdomain ownership (`srv1.myapp.com`) |
| Any | `*` | Any caller permitted |

**Connecting IP** is resolved strictly from trusted edge headers (`CLIENT_IP_HEADER` / `do-connecting-ip`) or trusted proxy hops.

**Domain verification** requires cryptographic or network proof:
1. **Client credentials (Recommended):** The downstream service signs one request to the [token endpoint](#client-credentials-flow) with an Ed25519 private key whose public JWK is registered with Daywalker (`POST /api/v1/keys/register`). The access token it gets back carries the proven domain, so later calls only need `Authorization: DPoP <access_token>` and a proof. Works across all clouds, serverless runtimes, containers, and CDNs (App Platform, Vercel, AWS Lambda, Cloudflare Workers).
2. **Domain-Signed Requests (RFC 9421 Ed25519):** The same key can sign each validation call instead.
3. **DNS Proof:** Hostname in `Origin` / `Referer` / `X-Caller-Origin` resolves via A/AAAA records to the connecting IP. Note that DNS proof fails behind CDNs, load balancers, or serverless egress proxies; use Ed25519 signing for production reliability.

### Signing requests with the SDK

**Recommended: Use [`@shelbyb/daywalker-sdk`](https://www.npmjs.com/package/@shelbyb/daywalker-sdk).** The SDK handles key generation, public key registration, request signing, digest computation, replay prevention, and token validation seamlessly.

#### 1. Install & Initialize
In your service repository:
```bash
npm install @shelbyb/daywalker-sdk
npx daywalker init --domain myservice.daywalker.dev [--do-app <digitalocean-app>]
```

`npx daywalker init` automatically:
- Generates an Ed25519 key pair.
- Registers the public key with Daywalker (`POST /api/v1/keys/register`) authenticated via `DAYWALKER_API_KEY`.
- Configures environment variables: `DAYWALKER_DOMAIN` and `DAYWALKER_SIGNING_KEY`.
- Optionally provisions secrets directly to DigitalOcean App Platform when `--do-app` is supplied.

Then open the Daywalker Dashboard, navigate to the token, and click **Connect** to add the domain to the token's allowed callers.

#### 2. Validate Tokens in Your Service Code
```typescript
import { daywalker } from "@shelbyb/daywalker-sdk";

// Initialize Daywalker client (reads DAYWALKER_API_KEY, DAYWALKER_DOMAIN, DAYWALKER_SIGNING_KEY from env)
const client = daywalker();

export async function handleRequest(incomingUserToken: string) {
  // Validate incoming user token (signs request with service Ed25519 key automatically)
  const result = await client.validateToken({ token: incomingUserToken });

  if (result.valid) {
    console.log(`Authorized user: ${result.userId}, Token: ${result.tokenName}`);
    console.log(`Remaining quota: ${result.rateLimit.remaining}/${result.rateLimit.limit} req/min`);
    return { ok: true, userId: result.userId, tenantId: result.tenantId };
  } else {
    console.warn(`Validation rejected [${result.error}]: ${result.message}`);
    return { ok: false, error: result.error, message: result.message };
  }
}
```

### Manual Request Signing (RFC 9421)

For custom runtimes or non-Node.js environments:

**1. Generate an Ed25519 key pair:**
```bash
npm run signing-key:generate -- api.myapp.com
```

**2. Register the public JWK:**
```bash
curl -X POST https://auth.daywalker.dev/api/v1/keys/register \
  -H "Authorization: Bearer $DAYWALKER_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"keyId":"key_ed25519_2026_10","domain":"api.myapp.com","publicKey":{"kty":"OKP","crv":"Ed25519","x":"…"}}'
```

**3. Send signed validation request with RFC 9421 headers:**
```http
POST /api/v1/tokens/validate HTTP/1.1
Host: auth.daywalker.dev
Authorization: Bearer <DAYWALKER_API_KEY>
Content-Type: application/json
Content-Digest: sha-256=:<base64-sha256-of-exact-body>:
Signature-Input: sig1=("@method" "@path" "@authority" "content-digest");created=<unix-seconds>;keyid="key_ed25519_2026_10";alg="ed25519"
Signature: sig1=:<base64-ed25519-signature>:

{"token":"srv_live_user_token_..."}
```

**Enforced security checks:**
- `created` timestamp must be within ±300s of server clock.
- Signatures are single-use nonces cached in Valkey for 5 minutes (`REPLAY_DETECTED` on reuse).
- `Content-Digest` guarantees payload integrity (`DIGEST_MISMATCH` if altered).
- Public keys are fetched strictly from local database/Valkey cache (zero outbound HTTP calls to caller domains).

<a name="client-credentials-flow"></a>

### Client credentials flow

Every client (your app) authenticates once with its **client credentials**: its API key plus its registered Ed25519 signing key. Daywalker answers with a short-lived JWT **access token** and a rotating **refresh token** (OAuth 2.0 [RFC 6749](https://datatracker.ietf.org/doc/html/rfc6749) §4.4 and §6, access tokens per [RFC 9068](https://datatracker.ietf.org/doc/html/rfc9068), refresh handling per the [OAuth 2.0 Security BCP, RFC 9700](https://datatracker.ietf.org/doc/html/rfc9700)). No request in this flow names a service; the JWT lists them.

```
client ── signed POST /api/v1/oauth/token (grant_type=client_credentials) ──▶ Daywalker
       ◀── access_token (15 min, lists services + user) + refresh_token (single use) ──
client ── POST /api/v1/tokens/validate  Authorization: DPoP <access_token> + DPoP proof ──▶ Daywalker
client ── POST /api/v1/oauth/token (grant_type=refresh_token) ──▶ new access_token + new refresh_token
```

**1. Get tokens** with a request signed per [RFC 9421](#manual-request-signing-rfc-9421) (`Authorization: Bearer <DAYWALKER_API_KEY>` plus `Signature` headers) and a [`DPoP` proof](#sender-constrained-tokens-with-dpop-rfc-9449). JSON or `application/x-www-form-urlencoded`:

```bash
# body: {"grant_type":"client_credentials"}   (optional: "scope":"gigpulse", "expires_in":600; 300-900 s)
curl -X POST https://auth.daywalker.dev/api/v1/oauth/token <signed headers> -d '{"grant_type":"client_credentials"}'
```

```json
{
  "access_token": "eyJhbGciOiJFZERTQSI…",
  "token_type": "DPoP",
  "expires_in": 900,
  "expires_at": 1791562767,
  "refresh_token": "eyJhbGciOiJFZERTQSI…",
  "refresh_expires_in": 2592000,
  "scope": "gigpulse devpulse",
  "services": ["gigpulse", "devpulse"],
  "jwks_uri": "https://auth.daywalker.dev/.well-known/jwks.json"
}
```

**2. Refresh** before (or after) the access token expires. No signature is needed, only the refresh token and a `DPoP` proof from the same key:

```bash
curl -X POST https://auth.daywalker.dev/api/v1/oauth/token \
  -H "Content-Type: application/json" \
  -H "DPoP: $DPOP_PROOF" \
  -d '{"grant_type":"refresh_token","refresh_token":"eyJhbGciOiJFZERTQSI…"}'
```

The response has the same shape: a **new** access token and a **new** refresh token. Refresh tokens are rotated and single use. Every grant starts a *family* stored in the database; only its newest refresh token works. Re-sending an older one is treated as theft: the whole family is revoked immediately (its access tokens stop validating too) and the client must authenticate again with its client credentials. Serialize refreshes (one at a time per client). The session also ends when the API key is revoked, the signing key is removed, the token's allowlist stops matching the caller, or after 30 days, and the client signs in again with its credentials. A refresh can narrow `scope` but never widen it; the services are re-resolved on every refresh, so a revoked entitlement drops out immediately.

**3. Use the access token.** Send it to Daywalker as `Authorization: DPoP <access_token>` plus a `DPoP` proof on `POST /api/v1/tokens/validate`, or verify it locally against the [JWKS](https://auth.daywalker.dev/.well-known/jwks.json) (`typ: at+jwt`, issuer `https://auth.daywalker.dev`). An expired token returns `401 ACCESS_TOKEN_EXPIRED`: refresh and retry.

| Error (`error` / `code`) | Meaning |
|---|---|
| `invalid_request` | Body isn't JSON/form, or `expires_in` isn't a number |
| `unsupported_grant_type` | `grant_type` is neither `client_credentials` nor `refresh_token` |
| `invalid_client` (401) | Missing/invalid signature or API key (`code` has the signature error) |
| `invalid_grant` (400) | Refresh token invalid, expired, already used, or its session was revoked |
| `invalid_scope` (400 / 403) | Malformed `scope`, or a slug the credentials can't use (`SERVICE_NOT_GRANTED`; the response lists the usable `services`) |
| `access_denied` (403) | The client's allowlist doesn't match (`DOMAIN_MISMATCH`), or none of its services are active (`SERVICE_INACTIVE`) |

#### JWT claims and `user`

The access token identifies the human behind the client credentials in a `user` object: `id` is the user's **public UUID** (`users.uuid`, a UUID v7 ([RFC 9562](https://datatracker.ietf.org/doc/html/rfc9562)) that never changes and is not the internal row id), plus `name` and `email`. `sub` / `client_id` identify the API key (the OAuth client), `sid` the session (refresh token family), and `jti` is unique per token. Treat `user` as informational once verified; it reflects the account when the token was issued (at most 15 minutes ago).

#### JWT hardening

| Control | How it's enforced |
|---|---|
| Asymmetric signatures only | EdDSA (Ed25519). The verifier allow-lists `EdDSA`, so `alg: none`, HS256 and RSA/EC tokens are rejected before any signature check, which also blocks algorithm-confusion attacks (public key used as an HMAC secret). Verify with the same strict allow-list in your own code. |
| Never decode before verifying | Daywalker only reads claims from `jwtVerify` results; the SDK does the same. |
| Short lifetime | 5–15 minutes (default 15); `expires_in` is clamped to 300–900 s. |
| Clock skew | At most 30 seconds tolerated on `exp` / `nbf`. |
| `iss`, `aud`, `typ` | Issuer `https://auth.daywalker.dev`; `aud` lists the service slugs (refresh tokens: the token endpoint only); `typ` is `at+jwt` / `rt+jwt`, so a refresh token can't be used as an access token and vice versa. |
| `jti`, `iat`, `nbf`, `exp`, `sub`, `aud` required | Tokens missing any of them are rejected; each token has a unique `jti`. |
| Refresh token rotation + reuse detection | Every refresh issues a new pair and invalidates the old refresh token atomically (compare-and-swap on the family's current `jti` in PostgreSQL). Reuse revokes the entire family and its access tokens. |
| Sender-constrained (mandatory) | DPoP binds access and refresh tokens to a client key (`cnf.jkt`); see above. |
| Live revocation | Revoked/expired API key, removed signing key, allowlist mismatch or a revoked session end the grant, even before the access token expires. |
| Responses never cached | `Cache-Control: no-store`, `Pragma: no-cache` on the token endpoint. |
| Key rotation | Public keys are published at `/.well-known/jwks.json` with a `kid`; set a new `LEASE_SIGNING_PRIVATE_KEY` to rotate. |

#### Sender-constrained tokens with DPoP (RFC 9449)

Bearer tokens work for whoever holds them, so every token here is bound to a key only your client has with **DPoP**. Generate an Ed25519 (`EdDSA`) or `ES256` key pair and send a `DPoP` proof header with the token request:

```http
POST /api/v1/oauth/token            (signed as usual, plus the required:)
DPoP: <proof JWT>
```

The proof is a JWT with header `typ: dpop+jwt`, `alg` `EdDSA` or `ES256`, and your **public** key as `jwk`; claims `htm` (`POST`), `htu` (the endpoint URL without query), `iat`, and a unique `jti`. Daywalker then:

- issues an access token and refresh token carrying `cnf: { "jkt": <key thumbprint> }` (RFC 7800) and answers `token_type: "DPoP"`;
- requires the same key to **refresh** (`400 invalid_dpop_proof`, `code: DPOP_REQUIRED`, without consuming the refresh token), and keeps the new pair bound to it;
- requires every `POST /api/v1/tokens/validate` call to use `Authorization: DPoP <access_token>` plus a fresh proof that adds `ath` (base64url SHA-256 of the access token). A bound token sent as plain `Bearer`, or with another key's proof, is refused (`401 DPOP_REQUIRED` / `INVALID_DPOP_PROOF`).

Proofs are accepted for 60 seconds after `iat` (30 s skew), once only (`DPOP_REPLAY` on reuse), and must name the exact method and URL. A proof with a private key in `jwk` is rejected. DPoP is **mandatory**: a token request or refresh without a `DPoP` proof is refused (`400 invalid_dpop_proof`, `code: DPOP_REQUIRED`), and so is any validate call that presents a bearer or unbound access token. Plain `Bearer` access tokens no longer exist (`token_type` is always `DPoP`), and refresh tokens issued before DPoP became mandatory stop working: clients must authenticate again with their client credentials and a proof. Server-provided DPoP nonces (RFC 9449 §8) are not implemented: proofs are already single use (`jti` replay cache shared through Valkey) and expire after 60 seconds. mTLS (RFC 8705) is not implemented either.

#### Storing tokens in web applications

Keep both tokens on your **server**, never in `localStorage` or JavaScript-readable cookies. If your web app needs to hold them in the browser, set them in an `HttpOnly; Secure; SameSite=Strict` (or `Lax`) cookie from your backend, so scripts (XSS) can't read them and cross-site requests (CSRF) don't carry them. The SDK's `buildTokenCookie()` / `daywalkerCookies()` helpers produce those headers. Keep the refresh token in a cookie scoped to your refresh route (`Path=/api/auth/refresh`) so it isn't sent anywhere else.

<a name="one-token-multiple-services"></a>

### One token, multiple services

If you run several Daywalker services (say `gigpulse` and `devpulse`), you don't need a token, a signing setup, and an allowlist per service. Give **one** API token a *primary* service plus any number of *additional* services, whitelist your domains and IPs once, and use that single `DAYWALKER_API_KEY` everywhere.

**1. Create the token** (dashboard: tick **Also cover these services** when generating or editing a token; or via the API):

```bash
curl -X POST https://auth.daywalker.dev/api/v1/tokens \
  -H "Authorization: Bearer $SESSION_JWT" -H "Content-Type: application/json" \
  -d '{"name":"Production","serviceId":"<gigpulse-id>","additionalServiceIds":["<devpulse-id>"],
       "allowedOrigins":["gigpulse.daywalker.dev","devpulse.daywalker.dev"]}'
```

`PATCH /api/v1/tokens/:id` with `additionalServiceIds` replaces the list (the primary service is never affected; omit the field to leave it alone). You can only add services you're entitled to (admins: any live service), and exclusive-tier rules apply as for any token.

**2. Connect each app** with the same API key. Each app (domain) generates and registers its own Ed25519 key; registering one domain's key never demotes another's. No service is named:

```bash
DAYWALKER_API_KEY=srv_live_… npx daywalker init --domain gigpulse.daywalker.dev
DAYWALKER_API_KEY=srv_live_… npx daywalker init --domain devpulse.daywalker.dev
```

**3. Authenticate and read the services from the JWT.** The [client credentials flow](#client-credentials-flow) returns a short-lived EdDSA access token listing every service slug the token covers:

```json
{
  "iss": "https://auth.daywalker.dev",
  "sub": "<token id>",
  "aud": ["gigpulse", "devpulse"],
  "scope": "gigpulse devpulse",
  "services": ["gigpulse", "devpulse"],
  "user": { "id": "018f3c2a-7b4e-7c53-9d3b-2f6d1c7e9a10", "name": "Ada Lovelace", "email": "ada@example.com" },
  "client_id": "<token id>",
  "sid": "<session / refresh token family id>",
  "jti": "5d1f…",
  "service": "gigpulse",
  "domain": "gigpulse.daywalker.dev",
  "service_limits": { "gigpulse": { "perMinute": 60, "perHour": 1000 }, "devpulse": { "perMinute": 120, "perHour": 5000 } },
  "service_features": { "gigpulse": { "exclusiveTier": false }, "devpulse": { "exclusiveTier": false } },
  "key_id": "…", "iat": 1791561867, "nbf": 1791561867, "exp": 1791562767
}
```

- `services` (and the identical `aud`) is the authoritative list. Verifying with your own slug as the audience (`jwtVerify(jwt, jwks, { audience: "devpulse" })`) rejects a token that doesn't include you.
- `service`, `limits`, and `features` describe the first service, for verifiers written before multi-service tokens. `service_limits` / `service_features` hold every service's values by slug.
- Send `"scope": "devpulse"` in the token request to narrow it to a subset (least privilege). A slug the token doesn't cover is refused with `403 invalid_scope` (`SERVICE_NOT_GRANTED`), never silently dropped.
- Only services that are usable *right now* are listed: not inactive/archived/`DRAFT`, not `TESTING` (unless the owner is an admin), and, for additional services, the owner must still be entitled. Revoking an entitlement removes the service from the next access token (and from validation) without touching the token.
- When validating a user's token, Daywalker serves the first service both that token and the caller's access token cover; if they share none the call is refused with `403 SERVICE_NOT_GRANTED`.

**Security properties:** the list is decided server-side at issue time from a signed request (RFC 9421, replay-protected) from an allowlisted domain/IP, carried in a short-lived (5–15 min) Ed25519-signed JWT, audience-bound to each listed service, and re-checked on every validation call (the API key and signing key must still be active); refresh tokens are single use, rotated, audience-bound to the token endpoint, capped at 30 days, and tied to the same API key, signing key and allowlist; and rate limits stay per token per service. Refresh token families live in PostgreSQL; revocation is mirrored to Valkey (per-instance memory if Valkey is down) so access tokens of a revoked session are refused without a database lookup.

**Browsers** can't sign, because the private key would be exposed. A browser-held token can only be restricted by IP, or left with an empty allowlist. To protect a token used from a web app, have your backend (or a proxy you control) add the token and call validate server-side.

### Troubleshooting

> For a complete step-by-step diagnostic guide, error code directory, and SDK setup solutions, see [TROUBLESHOOTING.md](./TROUBLESHOOTING.md).

| Message | Meaning and fix |
|---|---|
| `Caller IP '…' is not allowed … didn't identify its domain` | The allowlist has domain entries, but the request sent no signature and no hostname. Sign requests, or add the caller's IP. |
| `Caller '<host>' (IP '…') is not allowed …` | A hostname was sent but not proven: its DNS doesn't point at the connecting IP (typical behind a CDN or a PaaS). Sign requests for that domain. |
| `Signed domain '<domain>' is not on this API token's allowlist` | The signature is valid, but the domain doesn't match any entry. Add it, or a matching wildcard. |
| `INVALID_SIGNATURE` (unknown key) | The `keyid` is not registered for this service, or was revoked. Run `npx daywalker init` or register the key. |
| `INVALID_SIGNATURE` | The body sent differs from the body signed, the path or domain in the payload is wrong, or the private and published keys don't match. |
| `created` outside ±300s | The caller's clock is off; sync it (NTP). |
| `REPLAY_DETECTED` | A signature was reused. Sign every request fresh. |

If a Next.js caller in a container signs for the wrong domain, it's often deriving its origin from `request.nextUrl.origin`. That's the internal bind address (`http://0.0.0.0:3000`), not the public hostname, so set the signing domain explicitly.

---

## 🔐 Security Model

- **Sessions** are 7-day HttpOnly JWT cookies that are re-validated against the database on every API call: deleted users, role changes, password changes/resets, MFA changes, and "Sign out of all devices" revoke existing sessions immediately.
- **Two-factor authentication** by authenticator app (TOTP) or SMS (Twilio Verify), or both, is available to every user and strongly recommended for admins. Ten single-use recovery codes are shared across methods; codes cannot be replayed.
- **Signup** requires email verification before sign-in. Responses never reveal whether an email is registered. A repeat signup for an unverified address sends a choose-your-password link, so an earlier signup by someone else can't leave a password they know on the account.
- **Pre-release services** (`DRAFT` / `TESTING`) return 404 to non-admins on every endpoint, so they can't be discovered.
- **Brute-force protection:** sign-in, signup, MFA, password change, and password-reset endpoints are rate limited per IP and per account. Behind a proxy, set `CLIENT_IP_HEADER` (or `TRUST_PROXY_HOPS`) so client IPs can't be spoofed.
- **API token allowlists** are verified only from things a caller can't forge: the connecting IP from the edge, and hostnames proven by domain signature or DNS. See [Caller allowlists](#caller-allowlists).
- **Content-Security-Policy** with per-request script nonces, `frame-ancestors 'none'`, HSTS, and related headers on every page.
- **Audit log** (**Admin → Audit Log**) records sign-ins (including failures), signups, account security changes, billing events, and every admin mutation. Secrets are never written to it.
- **Secrets at rest:** passwords use bcrypt; API tokens, client secrets, and emailed links are stored as SHA-256 hashes; Stripe/SMTP/Twilio credentials and MFA secrets are AES-256-GCM encrypted with `ENCRYPTION_SECRET`.

---

<a name="database-migrations"></a>

## 🗄️ Database Migrations

Schema changes are managed with Prisma Migrate (`prisma/migrations`, committed to git).

| Command | Purpose |
|---|---|
| `npm run db:migrate -- --name <change>` | Create & apply a new migration in development after editing `schema.prisma` |
| `npm run db:deploy` | Apply pending migrations (production / CI). Runs automatically when the Docker container starts |
| `npm run db:status` | Show applied / pending migrations |
| `npm run db:reencrypt -- --old-secret <OLD> --new-secret <NEW>` | Re-encrypt database secrets (MFA secrets and every encrypted setting: SMTP, Stripe, Twilio) after rotating `ENCRYPTION_SECRET` |
| `npm run maintenance:prune` | Run data-retention cleanup once (also runs automatically every 6 hours in production) |
| `npm run signing-key:generate -- <domain>` | Generate an Ed25519 key pair for [domain-signed validate requests](#signing-requests-with-the-sdk) |
| `npm run db:transfer` | Copy schema, data, and migration history into an empty target database (historical: used for the DigitalOcean move; production started empty) |
| `npm run prisma:generate` | Regenerate the Prisma client (also run by `npm run build`) |

> Existing databases created earlier with `prisma db push` need a one-time baseline: `npx prisma migrate resolve --applied 0_init`.

---

<a name="deploying-to-aws"></a>

## ☁️ Deploying to AWS

The reference deployment runs on AWS (ECS Fargate, RDS PostgreSQL, ElastiCache for Valkey, CloudFront and an ALB), managed with Terraform in `infra/` and deployed by GitHub Actions. Apply the stacks in order (`network` → `edge` → `platform`); see [infra/README.md](infra/README.md). The workflows read the AWS account ID from the repository variable `AWS_ACCOUNT_ID`, and assume their roles through GitHub OIDC.

- **Image:** the `Dockerfile` builds a minimal standalone Next.js server (non-root, health-checked at `/api/health`). On start, `docker/entrypoint.sh` runs `prisma migrate deploy`. Set `RUN_MIGRATIONS=false` to disable.
- **Pipeline:** every merge to `main` runs the unit tests (`.github/workflows/release.yml`). After they pass, the pipeline waits for approval in the `release` environment. Approving creates the next patch tag and a GitHub release whose notes are the changelog sections added since the previous tag. Approving the `production` environment then builds that tag and rolls out the ECS service.
- **Environment setup (once per repository):** in **Settings → Environments** create `release` and `production`, add **Required reviewers** with only the release owner, and set the repository variables `AWS_ACCOUNT_ID`, `AWS_DEPLOY_ROLE_ARN`, and the Terraform role variables used by `infra/` workflows.
- **Changelog:** add a `## ` section to `CHANGELOG.md` for each user-visible change before merging. The release notes are taken from it.
- **Any other Docker host:** `docker build -t daywalker-api . && docker run -p 3000:3000 --env-file .env.production daywalker-api` behind a TLS-terminating proxy. Points at the same environment variables below.

### Health and status probes

`GET /api/health` is the liveness/readiness probe. It answers `200` when PostgreSQL responds and `503` when it doesn't, always with `Cache-Control: no-store`:

```json
{
  "status": "ok",
  "database": true,
  "valkey": true,
  "version": "1.0.0",
  "commit": "a1b2c3d4e5f6",
  "environment": "production",
  "uptime": 3821
}
```

`version` and `commit` come from the optional build-time `APP_VERSION` and `APP_COMMIT` variables (`SOURCE_COMMIT` is also accepted; the value is truncated to 12 characters) and read `unknown` when unset. `environment` is `APP_ENV` and `uptime` is whole seconds this instance has been serving.

Consumer-facing health is separate: `GET /api/v1/status` returns a coarse, unauthenticated `operational` / `degraded` / `down` state per component, rendered as a human-readable page at `/status`. Per-integration detail stays admin-only at **Admin → System Status**.

### Production environment variables
| Variable | Required | Notes |
|---|---|---|
| `DATABASE_URL` | ✅ | PostgreSQL connection string. Include `sslmode=require` when the database requires TLS (RDS in production) |
| `APP_ENV` | Optional | Deployment environment (`local`, `production`, `staging`). `NEXT_PUBLIC_APP_ENV` is accepted as a fallback. Default: `local` |
| `JWT_SECRET` | ✅ | ≥ 32 random chars. The app refuses to issue/verify sessions without it |
| `LEASE_SIGNING_PRIVATE_KEY` | ✅ | Ed25519 PKCS#8 PEM that signs access and refresh tokens and is published at `/.well-known/jwks.json`. Required in production; in development it is derived from `JWT_SECRET`. Set a new one to rotate |
| `ENCRYPTION_SECRET` | Recommended | Encrypts stored Stripe/SMTP/Twilio secrets; falls back to `JWT_SECRET`. Never rotate without re-saving settings |
| `WEBHOOK_SECRET` | ✅ for billing | Callers must send it as `x-webhook-secret`; the webhook is disabled when unset |
| `VALKEY_URL` | Recommended | `rediss://` TLS URL of the Valkey cluster (set from the ElastiCache endpoint by Terraform in production). `REDIS_URL` is accepted as a fallback |
| `NEXT_PUBLIC_APP_URL` | ✅ | Public base URL; used for email links, Stripe redirects, `robots.txt`, `sitemap.xml`, and canonical metadata. `APP_URL` is accepted as a fallback |
| `SWAGGER_SERVER_URL` | Optional | Explicit Swagger/OpenAPI server base URL override (`NEXT_PUBLIC_SWAGGER_SERVER_URL` and `SWAGGER_URL` are accepted as fallbacks) |
| `CLIENT_IP_HEADER` | ✅ for allowlists | Trusted client-IP header set by your edge, for example `cf-connecting-ip` on Cloudflare. Token allowlists depend on it. Set it to the header your edge proxy sets, and verify it with a test request before relying on allowlists. |
| `TRUST_PROXY_HOPS` | Optional | Proxies appending to `X-Forwarded-For` when no header is set (default `1`) |
| `DISABLE_SCHEDULED_MAINTENANCE` | Optional | `true` to turn off the built-in 6-hourly retention cleanup |
| `APP_VERSION` | Optional | Build-time release identifier reported by `/api/health`. Default: `unknown` |
| `APP_COMMIT` | Optional | Build-time commit SHA reported by `/api/health`, truncated to 12 characters (`SOURCE_COMMIT` is accepted as a fallback). Default: `unknown` |
| `DATABASE_READ_URL` | Optional | Connection string for a read replica used by analytics queries (`DATABASE_RO_URL`, `DATABASE_REPLICA_URL`, and `STANDBY_DATABASE_URL` are accepted as fallbacks). Falls back to `DATABASE_URL`. Not set in production |
| `PRISMA_LOG` | Optional | `true` to log Prisma `warn` and `error` events |
| `RUN_MIGRATIONS` | Optional | `false` to stop the Docker entrypoint running `prisma migrate deploy` on boot |
| `TEST_DATABASE_URL` | Optional | Database used by `npm test` / `npm run test:coverage` (see [Testing](#-testing)) |

Stripe, SMTP, Twilio, and signup settings are configured in **Admin → Settings**, not environment variables.

### Stripe setup
Stripe needs two webhook endpoints, one per kind of event:

| Kind | Endpoint URL | Stripe endpoint type |
|---|---|---|
| Platform | `https://<your-domain>/api/v1/webhooks/stripe` | Events on your account |
| Connect | `https://<your-domain>/api/v1/webhooks/stripe-connect` | Events on connected accounts |

1. In **Admin → Settings → Stripe Credentials**, save your publishable and secret keys (`sk_test_…` for sandbox, `sk_live_…` for real charges) and click **Test Stripe Connection**.
2. In the Stripe Dashboard → Developers → Webhooks, create both endpoints above. For the platform endpoint, subscribe to `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `customer.subscription.updated` and `customer.subscription.deleted`. For the Connect endpoint, subscribe to `checkout.session.completed`, `customer.subscription.updated` and `customer.subscription.deleted`.
3. In **Admin → Settings → Webhook Endpoints**, open each tab and paste that endpoint's signing secret (`whsec_…`).

Without a Stripe key, paid checkouts are simulated in development and refused in production.

In production the in-memory data fallback is disabled: if PostgreSQL is unreachable, requests fail (and `/api/health` returns 503) rather than serving demo data.

---

## 🧪 Testing

```bash
npm test                # run the suite
npm run test:coverage   # same, plus a coverage report; fails under 80% line coverage
```
Coverage uses Node's built-in test coverage (no extra dependencies) and writes `coverage/lcov.info`. The [CI workflow](./.github/workflows/ci.yml) runs it on every pull request and every merge to `main`, against Postgres 16 and Valkey 9 service containers.

Tests run against a separate database (`auth_token_test` on the local Docker Postgres, override with `TEST_DATABASE_URL`) so they never touch your development data. Create it once with:
```bash
docker exec auth-token-postgres psql -U postgres -c "CREATE DATABASE auth_token_test;"
```

DNS lookups, signing keys, email, and Twilio are faked in tests (`setDnsOverridesForTests`, `setSigningKeysForTests`, `captureEmailsForTests`, `mockTwilioForTests`), so the suite needs no network access.

---

## 📚 Documentation

- **First-time setup:** [docs/getting-started.md](docs/getting-started.md)
- **Operations and deployment:** [infra/README.md](infra/README.md) (Terraform stacks)
- **Troubleshooting:** [TROUBLESHOOTING.md](TROUBLESHOOTING.md)
- **Licensing service:** [docs/licensing.md](docs/licensing.md)

The in-app guides below are also served at `/docs`.

The guide site at `/docs` is assembled from source, not from Markdown files: each guide is a `DocPage` in `src/lib/docs/guides/<slug>.ts`, the shared types and the backtick helper (`md`) live in `src/lib/docs/types.ts`, and `src/lib/docs/pages.ts` imports every guide into `DOC_PAGES` in reading order and derives the navigation from it. Adding a guide means adding a module and one import.

| # | Guide | Path |
|---|---|---|
| 1 | Getting started | `/docs/getting-started` |
| 2 | Key concepts | `/docs/concepts` |
| 3 | Validating tokens | `/docs/validating-tokens` |
| 4 | One token, several services | `/docs/multiple-services` |
| 5 | Rate limits | `/docs/rate-limits` |
| 6 | Caller allowlists | `/docs/caller-allowlists` |
| 7 | Client credentials | `/docs/client-credentials` |
| 8 | Request signing (RFC 9421) | `/docs/request-signing` |
| 9 | Config bundles | `/docs/config-bundles` |
| 10 | Service lifecycle | `/docs/service-lifecycle` |
| 11 | Billing and entitlements | `/docs/billing-and-entitlements` |
| 12 | Error code reference | `/docs/error-codes` |
| 13 | Troubleshooting | `/docs/troubleshooting` |

Machine- and crawler-facing files sit alongside them:

| File | Source | Purpose |
|---|---|---|
| `/llms.txt` | `public/llms.txt` | Guide index for language models |
| `/.well-known/security.txt` | `public/.well-known/security.txt` | Security contact ([RFC 9116](https://datatracker.ietf.org/doc/html/rfc9116)) |
| `/robots.txt` | `src/app/robots.ts` | Generated per deployment from `NEXT_PUBLIC_APP_URL` |
| `/sitemap.xml` | `src/app/sitemap.ts` | Generated, includes every guide |
| `/opengraph-image` | `src/app/opengraph-image.tsx` | Generated social preview image |

---

## 📡 API Endpoints Overview

User guides live at `/docs`; full interactive request and response documentation is at `/docs/api` (Swagger UI) and `/api/docs` (OpenAPI 3.0 JSON).

| Method | Endpoint | Description | Auth |
|---|---|---|---|
| `POST` | `/api/v1/tokens/validate` | Token validation, allowlist check & sliding rate limits ([details](#-how-token-validation-works)) | Public (token in body) / DPoP access token / RFC 9421 Signed |
| `POST` | `/api/v1/keys/register` | Register Ed25519 public key (JWK) for RFC 9421 domain signing | Bearer API Key |
| `GET` | `/api/v1/keys` | List registered signing keys for a domain | Bearer API Key |
| `DELETE` | `/api/v1/keys/:keyId` | Revoke signing key and end associated OAuth sessions | Bearer API Key |
| `POST` | `/api/v1/oauth/token` | OAuth 2.0 token endpoint: `client_credentials` and `refresh_token` grants, returns an access token JWT listing every service the credentials cover ([details](#client-credentials-flow)) | Signed Request (client credentials) / Refresh token |
| `POST` | `/api/v1/oauth/introspect` | OAuth 2.0 token introspection ([RFC 7662](https://datatracker.ietf.org/doc/html/rfc7662)). Answers whether an access or refresh token is still live — anything unknown, expired, rotated out, or revoked is reported as the bare `{"active": false}` | DPoP access token / RFC 9421 Signed |
| `POST` | `/api/v1/oauth/revoke` | OAuth 2.0 token revocation ([RFC 7009](https://datatracker.ietf.org/doc/html/rfc7009)). Revokes the refresh-token family the presented token belongs to; only the client the session was issued to can revoke it. Always `200` with an empty body | DPoP access token / RFC 9421 Signed |
| `GET` | `/.well-known/jwks.json` | Public JWKS for verifying access token JWTs | Public |
| `GET` | `/.well-known/oauth-authorization-server` | Authorization server metadata ([RFC 8414](https://datatracker.ietf.org/doc/html/rfc8414)): token, introspection, revocation and JWKS URLs, supported grants and DPoP algorithms | Public |
| `POST` | `/api/v1/auth/login` | Sign in with email and password | Public |
| `POST` | `/api/v1/auth/login/mfa` | Complete sign-in with TOTP, SMS, or recovery code | MFA challenge token |
| `POST` | `/api/v1/auth/login/mfa/sms` | Send sign-in SMS code to enrolled phone | MFA challenge token |
| `GET/POST` | `/api/v1/auth/signup` | Public signup status / create account | Public |
| `POST` | `/api/v1/auth/verify-email` | Confirm email address via token link or JSON payload | Emailed token |
| `POST` | `/api/v1/auth/verify-email/resend` | Re-send email verification link | Public |
| `GET` | `/api/v1/auth/me` | Current profile, billing tier, and entitlements | Bearer / Cookie |
| `PATCH` | `/api/v1/auth/me` | Update display name | Authenticated |
| `POST` | `/api/v1/auth/logout` | Terminate session (`{"all": true}` for all devices) | Authenticated |
| `POST` | `/api/v1/auth/password` | Change password (requires current password) | Authenticated |
| `POST` | `/api/v1/auth/password/forgot` | Email password reset link | Public |
| `GET/POST` | `/api/v1/auth/password/reset` | Check an emailed reset token, or reset the password with it | Emailed token |
| `GET/POST` | `/api/v1/auth/mfa` | TOTP status, QR setup, verification, disable | Authenticated |
| `POST` | `/api/v1/auth/mfa/sms` | SMS 2FA phone enrollment, verify, disable | Authenticated |
| `GET` | `/api/v1/tiers` | List active billing tiers | Authenticated |
| `POST` | `/api/v1/tiers` | Create new billing tier | Admin |
| `GET/PATCH/DELETE` | `/api/v1/tiers/:id` | Get, update, or archive billing tier | Admin |
| `POST` | `/api/v1/tiers/bulk` | Bulk update service tier assignments | Admin |
| `POST` | `/api/v1/billing/checkout` | Create Stripe Checkout session for tier or service | User session |
| `GET` | `/api/v1/services` | List registered services (non-admins see only live ones) | Authenticated |
| `POST` | `/api/v1/services` | Register a new service | Admin |
| `GET` | `/api/v1/services/:id` | Get service details by ID | Authenticated |
| `PATCH` | `/api/v1/services/:id` | Update limits and status (`ACTIVE`, `INACTIVE`, `ARCHIVED`, `DRAFT`, `TESTING`, `SUSPENDED`, `REVOKED`) | Admin |
| `DELETE` | `/api/v1/services/:id` | Deactivate/archive service | Admin |
| `POST` | `/api/v1/services/:slug/bundle` | Fetch encrypted config bundle sealed under derived `licenseKey` | Signed Request / DPoP Token |
| `POST` | `/api/v1/admin/revoke` | Revoke a service, key, token, or domain | Admin |
| `POST` | `/api/v1/admin/services/:id/rotate-secret` | Rotate encrypted service secret | Admin |
| `POST` | `/api/v1/admin/services/:id/status` | Update service status (`ACTIVE`, `SUSPENDED`, `REVOKED`) | Admin |
| `GET` | `/api/v1/entitlements` | List user entitlements | Authenticated |
| `POST` | `/api/v1/entitlements` | Grant service access | Admin |
| `DELETE` | `/api/v1/entitlements` | Revoke service access | Admin |
| `GET` | `/api/v1/tokens` | List API tokens owned by user | Authenticated |
| `POST` | `/api/v1/tokens` | Issue new API token (single-reveal secret); `additionalServiceIds` makes it cover more services | Authenticated |
| `GET` | `/api/v1/tokens/:id` | Get API token details | Authenticated |
| `PATCH` | `/api/v1/tokens/:id` | Update token name, allowlist, additional services (`additionalServiceIds`), expiration, or status | Authenticated |
| `DELETE` | `/api/v1/tokens/:id` | Revoke API token | Authenticated |
| `POST` | `/api/v1/tokens/:id/connect` | Verify domain signing keys and add to token allowlist | Token owner / Admin |
| `GET` | `/api/v1/tokens/logs` | Query validation usage logs across your tokens (filter by token, service, origin, status, period) | Authenticated |
| `GET` | `/api/v1/tokens/:id/logs` | Validation usage logs for one token | Token owner / Admin |
| `GET` | `/api/v1/user/analytics` | User API usage metrics, rate limit headroom & top origins | Authenticated |
| `GET` | `/api/v1/admin/users` | List platform users with search and pagination | Admin |
| `POST` | `/api/v1/admin/users` | Create user with assigned role and tier | Admin |
| `GET` | `/api/v1/admin/users/:id` | Get user profile | Admin |
| `PATCH` | `/api/v1/admin/users/:id` | Update user role, tier, email, name, or password | Admin |
| `DELETE` | `/api/v1/admin/users/:id` | Delete user account | Admin |
| `POST` | `/api/v1/admin/users/:id` | Resend verification email / mark email verified | Admin |
| `GET` | `/api/v1/admin/users/:id/details` | Full user details with entitlements and tokens | Admin |
| `POST` | `/api/v1/admin/users/:id/invite` | Send invite or password reset email | Admin |
| `GET` | `/api/v1/admin/credentials` | List client credentials | Admin |
| `POST` | `/api/v1/admin/credentials` | Issue new client credentials | Admin |
| `GET/PATCH/DELETE` | `/api/v1/admin/credentials/:id` | Get, update, or revoke client credential | Admin |
| `GET` | `/api/v1/admin/analytics/overview` | Platform overview metrics & traffic trends | Admin |
| `GET` | `/api/v1/admin/analytics/credentials` | Client credentials usage analytics | Admin |
| `GET` | `/api/v1/admin/analytics/origins` | Caller origins and traffic metrics | Admin |
| `GET` | `/api/v1/admin/audit` | Query audit log with filtering and pagination | Admin |
| `GET` | `/api/v1/admin/status` | Integration health (`?refresh=1` bypasses cache) | Admin |
| `GET/POST` | `/api/v1/admin/settings` | Payment gateway settings & connection test | Admin |
| `GET/POST` | `/api/v1/admin/settings/signup` | Get or toggle public signup | Admin |
| `GET/POST` | `/api/v1/admin/settings/twilio` | Twilio SMS 2FA settings & test | Admin |
| `GET/POST` | `/api/v1/admin/settings/email` | SMTP settings & test email | Admin |
| `GET/POST` | `/api/v1/admin/settings/retention` | Retention periods & manual log cleanup | Admin |
| `GET` | `/api/v1/scopes` | List API permission scopes | Admin |
| `POST` | `/api/v1/webhooks/stripe` | Stripe billing webhook | `Stripe-Signature` |
| `POST` | `/api/v1/webhooks/provision` | Generic billing entitlement webhook | `x-webhook-secret` header |
| `GET` | `/api/health` | Liveness / DB readiness probe, plus `version`, `commit`, `environment`, and `uptime` | Public |
| `GET` | `/api/v1/status` | Coarse platform status (`operational` / `degraded` / `down` per component); human-readable page at `/status` | Public |
| `GET` | `/api/docs` | OpenAPI 3.0 JSON specification | Public |
| `GET` | `/docs` | User documentation site (guides linking into Swagger) | Public |
| `GET` | `/docs/api` | Interactive Swagger UI | Public |
