<p align="center">
  <img src="public/brand/logo-512.png" alt="Daywalker" width="160">
</p>

<h1 align="center">Service Authorization &amp; Token Validation Platform</h1>

[![Node.js](https://img.shields.io/badge/Node.js-24_LTS-5FA04E?logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![Next.js](https://img.shields.io/badge/Next.js-15.5-000000?logo=nextdotjs&logoColor=white)](https://nextjs.org/)
[![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-06B6D4?logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)
[![Prisma](https://img.shields.io/badge/Prisma-6.19-2D3748?logo=prisma&logoColor=white)](https://www.prisma.io/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16%2B-4169E1?logo=postgresql&logoColor=white)](https://www.postgresql.org/)
[![Valkey](https://img.shields.io/badge/Valkey-9-6983FF?logo=valkey&logoColor=white)](https://valkey.io/)
[![Stripe](https://img.shields.io/badge/Stripe-Checkout-635BFF?logo=stripe&logoColor=white)](https://stripe.com/)
[![Docker](https://img.shields.io/badge/Docker-ready-2496ED?logo=docker&logoColor=white)](./Dockerfile)
[![DigitalOcean](https://img.shields.io/badge/Deploy-DigitalOcean-0080FF?logo=digitalocean&logoColor=white)](./.do/app.yaml)
[![OpenAPI](https://img.shields.io/badge/OpenAPI-3.0-6BA539?logo=openapiinitiative&logoColor=white)](#-api-endpoints-overview)
[![Twilio](https://img.shields.io/badge/Twilio-Verify_SMS_2FA-F22F46?logo=twilio&logoColor=white)](https://www.twilio.com/docs/verify)
[![Resend](https://img.shields.io/badge/Email-Resend_SMTP-000000?logo=resend&logoColor=white)](https://resend.com/)
[![CI](https://img.shields.io/badge/CI-GitHub_Actions-2088FF?logo=githubactions&logoColor=white)](./.github/workflows/ci.yml)
[![Coverage](https://img.shields.io/badge/coverage-%E2%89%A580%25_enforced-brightgreen?logo=nodedotjs&logoColor=white)](#-testing)

<p align="center">
  <a href="#-key-features"><b>🚀 Features</b></a>&nbsp;&nbsp;•&nbsp;&nbsp;
  <a href="#-tech-stack"><b>🧱 Tech Stack</b></a>&nbsp;&nbsp;•&nbsp;&nbsp;
  <a href="#quick-start"><b>🛠️ Quick Start</b></a>&nbsp;&nbsp;•&nbsp;&nbsp;
  <a href="#-how-token-validation-works"><b>🔑 Token Validation</b></a>&nbsp;&nbsp;•&nbsp;&nbsp;
  <a href="#-security-model"><b>🔐 Security</b></a>
  <br>
  <a href="#database-migrations"><b>🗄️ Migrations</b></a>&nbsp;&nbsp;•&nbsp;&nbsp;
  <a href="#deploying-to-digitalocean"><b>☁️ Deploying</b></a>&nbsp;&nbsp;•&nbsp;&nbsp;
  <a href="#-testing"><b>🧪 Testing</b></a>&nbsp;&nbsp;•&nbsp;&nbsp;
  <a href="#-api-endpoints-overview"><b>📡 API Reference</b></a>
</p>

<p align="center">
  <sub>
    <b>Token validation:</b>&nbsp;
    <a href="#request-and-response">Request &amp; response</a>&nbsp;·&nbsp;
    <a href="#whats-checked-in-order">Checks</a>&nbsp;·&nbsp;
    <a href="#rate-limits">Rate limits</a>&nbsp;·&nbsp;
    <a href="#caller-allowlists">Allowlists</a>&nbsp;·&nbsp;
    <a href="#signing-requests">Signing requests</a>&nbsp;·&nbsp;
    <a href="#troubleshooting">Troubleshooting</a>
  </sub>
</p>

A multi-tenant API token issuance, entitlement management, validation, and analytics platform built with **Next.js App Router**, **Tailwind CSS**, **Prisma ORM**, **PostgreSQL**, and **Valkey**.

Designed specifically for securing monetized utilities, premium npm packages, and external microservices with sub-25ms validation and per-service, per-minute and per-hour sliding-window rate limiting.

---

## 🚀 Key Features

- **Role-Based Access Control (RBAC):** `ADMIN` (system configuration, rate limits, user entitlements, analytics) and `USER` (token management for entitled services).
- **Service Registry & Entitlements:** Register services with per-minute and per-hour rate limits and token caps. Users cannot issue tokens for services they are not explicitly entitled to.
- **Service Lifecycle Statuses:** `ACTIVE`, `INACTIVE`, `ARCHIVED`, plus two admin-only pre-release statuses: `DRAFT` (hidden from users, never validates) and `TESTING` (hidden from users, validates only admin-owned tokens).
- **Cryptographic Token Issuance:** Generates `srv_live_<entropy>` tokens, stored as SHA-256 digests in PostgreSQL, with single-reveal secret modal display.
- **High-Performance Validation API:** `POST /api/v1/tokens/validate` with atomic Valkey sliding-window counters (per minute and per hour), returning validation status, token and owner IDs, and rate-limit metadata. See [How Token Validation Works](#-how-token-validation-works).
- **Caller Allowlists:** Restrict a token to IP addresses, CIDR ranges, domains, or wildcard domains, verified from headers that can't be forged: the connecting IP, Ed25519 domain-signed requests, or DNS.
- **Self-Service Signup:** Admin-toggleable public signup with email verification. Service-specific signup links (`/signup?service=<slug>`) grant that service to the new account.
- **Outage Resilience:** Seamless in-memory fallback for token caching and sliding windows if Valkey or PostgreSQL connections undergo maintenance or restart.
- **Admin Analytics Dashboard:** Aggregate validation throughput across 24h, 7d, 30d, and all-time windows with visual trend charts, most popular service detection, error/rate-limit hit rates, and token usage frequency leaderboards.
- **System Status Page:** Admin-only live health of PostgreSQL, Valkey, Stripe, SMTP (Resend), and Twilio, at **Admin → System Status**.
- **Public OpenAPI 3.0 / Swagger UI:** Interactive documentation at `/docs` and `/api/docs`.
- **Stripe Billing:** Self-service tier upgrades through Stripe Checkout (subscriptions or one-time), with access granted only after a signature-verified Stripe webhook confirms payment, and downgrades when subscriptions end.
- **Billing Webhook Provisioning:** `POST /api/v1/webhooks/provision` (shared-secret authenticated) for other checkout platforms to grant and revoke entitlements.
- **Account Security:** Two-factor authentication by authenticator app (TOTP) or SMS (Twilio Verify) with shared recovery codes, password reset by email, email invites, revocable sessions ("sign out everywhere"), login rate limiting, and a full audit log.
- **Provider-agnostic Email:** SMTP settings (host, port, TLS, credentials, sender) stored encrypted in the database and managed by admins — switch providers without code changes.
- **Data Retention:** Usage and audit logs are pruned automatically on admin-configurable schedules.

---

## 🧱 Tech Stack

| Layer | Technology | Purpose |
|---|---|---|
| Runtime | [Node.js](https://nodejs.org/) 24 LTS | Pinned via `.nvmrc`, `.node-version`, `engines`, and the Docker image |
| Framework | [Next.js](https://nextjs.org/) 15 (App Router) | UI pages, API route handlers, middleware, standalone server output |
| UI | [React](https://react.dev/) 19, [Tailwind CSS](https://tailwindcss.com/) 4, [Font Awesome](https://fontawesome.com/) icons | Dashboard and admin console |
| State | [Zustand](https://zustand-demo.pmnd.rs/) | Client-side dashboard and settings state |
| Language | [TypeScript](https://www.typescriptlang.org/) 5.9 (strict) | End-to-end type safety |
| Database | [PostgreSQL](https://www.postgresql.org/) 16+ | Users, tiers, services, tokens, usage and audit logs |
| ORM & Migrations | [Prisma](https://www.prisma.io/) 6 | Typed queries and versioned migrations (`prisma migrate`) |
| Cache & Rate Limiting | [Valkey](https://valkey.io/) 9 via [iovalkey](https://github.com/valkey-io/iovalkey) | Sliding-window rate limits and signature nonces (in-memory fallback if Valkey is down) |
| Authentication | [jose](https://github.com/panva/jose) (JWT), [bcryptjs](https://github.com/dcodeIO/bcrypt.js), built-in RFC 6238 TOTP, [qrcode](https://github.com/soldair/node-qrcode) | Sessions, password hashing, two-factor enrollment |
| SMS | [Twilio Verify](https://www.twilio.com/docs/verify) (REST over `fetch`, no SDK) | SMS two-factor codes |
| Payments | [Stripe](https://stripe.com/) (`stripe` 23) | Checkout sessions, subscriptions, signed webhooks |
| Email | [Nodemailer](https://nodemailer.com/) 10 over SMTP | Invites, verification, and password resets via any SMTP provider (e.g. Resend) |
| API Docs | [Swagger UI](https://swagger.io/tools/swagger-ui/) (`swagger-ui-react`) | Interactive OpenAPI 3.0 docs at `/docs` |
| Testing | Node.js test runner + [tsx](https://tsx.is/) | Unit, integration, and end-to-end tests against a dedicated test database |
| Deployment | Docker (multi-stage, non-root), DigitalOcean App Platform & Managed PostgreSQL | Production hosting, health checks, migrations on boot |

---

<a name="quick-start"></a>

## 🛠️ Quick Start

### Requirements
- **Node.js 24 (LTS)** — pinned in `.nvmrc`, `.node-version`, `package.json` `engines`, and the `Dockerfile`. `.npmrc` sets `engine-strict`, so `npm install` fails on other versions. Run `nvm use` (or `fnm use`) in the project directory.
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
Open [http://localhost:3000](http://localhost:3000) in your browser. Users manage their name, password, two-factor authentication, and sessions from **Account** (click your name in the navbar).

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

Downstream services call `POST /api/v1/tokens/validate` to check an API token before serving a request. The endpoint is public: the token itself is the credential.

### Request and response

```bash
curl -X POST https://auth.daywalker.dev/api/v1/tokens/validate \
  -H "Content-Type: application/json" \
  -d '{"token": "srv_live_…", "serviceSlug": "my-service"}'
```

The body carries **only** `token` and `serviceSlug`. Anything that identifies the caller (its domain or proof of it) comes from **headers**, never the body.

A successful response:

```json
{
  "valid": true,
  "serviceSlug": "my-service",
  "tokenId": "cm…",
  "tokenName": "Production backend",
  "userId": "cm…",
  "rateLimit": { "limit": 60, "remaining": 59, "reset": 1791561867 },
  "rateLimitHourly": { "limit": 1000, "remaining": 999, "reset": 1791565407 }
}
```

`rateLimit` is the per-minute window and `rateLimitHourly` the per-hour window; `reset` is when `remaining` next goes up (Unix seconds). The same values are sent as headers: `X-RateLimit-Limit` / `-Remaining` / `-Reset` (per minute) and `X-RateLimit-Hourly-Limit` / `-Remaining` / `-Reset` (per hour), plus `X-Response-Time`. Calls against a `TESTING` service also return `"stage": "testing"` and `X-Service-Stage: testing`.

### What's checked, in order

The first check that fails decides the response. Every response has `valid`, plus `error` and `message` on failure.

| # | Check | Failure |
|---|---|---|
| 1 | `token` and `serviceSlug` are present | `400` |
| 2 | Token looks like `srv_live_…` (≥ 40 chars) | `401` Invalid token format |
| 3 | A token with that SHA-256 hash exists | `401` Invalid or nonexistent API token |
| 4 | Token is `ACTIVE` (not revoked) | `401` API token is revoked |
| 5 | Token hasn't passed `expiresAt` | `401` API token has expired |
| 6 | The caller matches the token's allowlist, if it has one (see below) | `403` |
| 7 | The token belongs to `serviceSlug` | `403` not entitled to access service |
| 8 | Service isn't `DRAFT`, and if `TESTING`, the token's owner is an admin | `403` |
| 9 | Service is active | `403` Service is currently inactive |
| 10 | Per-token, per-service sliding-window rate limits: per minute **and** per hour | `429` with `Retry-After` |

Steps 6–10 are recorded in the token's usage log (status code, IP, origin, user agent) for analytics.

### Rate limits

Each token gets two sliding windows per service, checked together in one atomic Valkey script:

| Window | Limit | Fallbacks |
|---|---|---|
| Per minute | the service's `rateLimitPerMinute` | owner's tier, then 60 |
| Per hour | the service's `rateLimitPerHour` | owner's tier, then 1,000 |

- A request counts toward the windows **only if both allow it**, so retrying while over the per-minute limit doesn't use up the hourly budget.
- A `429` names the window that was exceeded (`Rate limit of 1000 req/hour exceeded …`) and includes both windows in the body.
- `Retry-After` is the number of seconds until the blocking window actually has room (when its oldest counted request expires), not a fixed delay.
- Without Valkey, limits fall back to per-instance memory with the same rules (not shared across instances).

Client credentials (`X-Client-Id` / `X-Client-Secret`) are not rate limited.

### Caller allowlists

A token with an empty allowlist accepts any caller. Otherwise each entry is one of:

| Entry | Example | Passes when |
|---|---|---|
| IP address | `203.0.113.7`, `2001:db8::1` | the connecting IP is that address |
| CIDR range | `198.51.100.0/24`, `2001:db8::/32` | the connecting IP is inside the range |
| Domain | `api.myapp.com` | the caller **proves** that hostname (see below) |
| Wildcard | `*.myapp.com` | the caller proves a subdomain (`a.myapp.com`, not `myapp.com` itself) |
| Any | `*` | any caller |

Entries are normalized when saved (`https://api.myapp.com/x` → `api.myapp.com`). Entries that can't be verified, such as `*.com` or `exa mple.com`, are rejected.

**The connecting IP** is read only from the trusted edge header (`CLIENT_IP_HEADER`, `do-connecting-ip` on App Platform) or the proxy-appended `X-Forwarded-For` hop, never from headers a caller sets such as `X-Real-IP`. If no trustworthy IP is available, allowlisted tokens are refused.

**A hostname in a header is only a claim**, since any server can put any domain in `Origin`. A domain or wildcard entry needs one of two proofs:

1. **Domain-signed request (recommended; works on any host).** The caller signs the request with an Ed25519 key whose public half it publishes on the domain. Because the key is fetched from the domain over HTTPS, a valid signature proves the sender controls the domain, whether it runs on App Platform, Vercel, Lambda, Cloudflare Workers, or behind any CDN or NAT.
2. **DNS.** The hostname the caller sends in `Origin`, `Referer`, or `X-Caller-Origin` has A/AAAA records that include the connecting IP (a domain entry also passes if it resolves to the connecting IP by itself). This only works when the caller's outbound IP is what its DNS points at. It **fails behind CDNs, load balancers, and shared egress** such as DigitalOcean App Platform, so use signing there.

IP and CIDR entries are compared with the connecting IP only, never with other addresses a hostname resolves to, because anyone can publish DNS for their own domain listing someone else's IP.

### Signing requests

**The easy way: the SDK.** [`@shelbyb/daywalker-sdk`](https://github.com/Shelbyb/daywalker-sdk) ([npm](https://www.npmjs.com/package/@shelbyb/daywalker-sdk)) does all of this for you, for any service:

```bash
npm install @shelbyb/daywalker-sdk
npx daywalker init --domain myservice.daywalker.dev --service my-service-slug [--do-app <digitalocean-app>]
```

```ts
import { daywalker } from "@shelbyb/daywalker-sdk";
const result = await daywalker().validateToken(); // signed, uses DAYWALKER_API_KEY + DAYWALKER_SERVICE_SLUG
```

`init` generates the key, adds the `/.well-known/daywalker-keys.json` route, and writes `DAYWALKER_SERVICE_SLUG`, `DAYWALKER_DOMAIN`, and `DAYWALKER_SIGNING_KEY` (and sets them on a DigitalOcean app with `--do-app`). Each service sets its own `DAYWALKER_SERVICE_SLUG`. Then click **Connect** on the token in the dashboard: it verifies the domain is publishing its key and adds it to the token's allowed callers. See the [SDK README](https://github.com/Shelbyb/daywalker-sdk#readme) for Express, key rotation, and options.

**By hand**, for other languages or custom setups:

**1. Generate a key pair** for the calling service's domain:

```bash
npm run signing-key:generate -- api.myapp.com
```

This prints a private key (store it as a **secret** env var on the caller, e.g. `DAYWALKER_SIGNING_KEY`) and a public key document.

**2. Publish the public key** at `https://api.myapp.com/.well-known/daywalker-keys.json`:

```json
{ "keys": [{ "kty": "OKP", "crv": "Ed25519", "x": "…", "kid": "key-2026-10-09", "use": "sig", "alg": "EdDSA" }] }
```

It must be served by the domain itself over HTTPS, with no redirects. Documents containing a private key component (`d`) are rejected.

**3. Sign each validate request** with these headers:

| Header | Value |
|---|---|
| `X-Daywalker-Domain` | the signing domain, e.g. `api.myapp.com` |
| `X-Daywalker-Key-Id` | optional `kid` from the key document |
| `X-Daywalker-Timestamp` | Unix seconds, within 300s of the server clock |
| `X-Daywalker-Nonce` | random and single-use, 16–128 base64url characters |
| `X-Daywalker-Signature` | base64url Ed25519 signature of the payload below |

The signed payload is these lines joined with `\n`:

```
daywalker-v1
POST
/api/v1/tokens/validate
api.myapp.com
<timestamp>
<nonce>
<hex SHA-256 of the exact request body>
```

Send exactly the body string you hashed. The dashboard's **"Node.js (Signed)"** snippet is a complete, dependency-free helper.

**What the server enforces:**
- Each nonce is single-use (tracked in Valkey for about 11 minutes), and timestamps must be fresh, so captured requests can't be replayed.
- The body hash stops anyone swapping the token in a captured request.
- Key fetches are HTTPS-only, to public IP addresses only (checked at connect time, which blocks SSRF and DNS rebinding), with no redirects, a 2s timeout, and a 64 KB cap.
- Keys are cached for 10 minutes and refetched if a signature doesn't match, so key rotation is picked up automatically. To rotate, publish the new key alongside the old one, switch the caller over, then remove the old key.

A request whose signature headers are present but invalid is rejected with `403 Invalid domain signature: <reason>`, even if another proof would have passed.

**Browsers** can't sign, because the private key would be exposed. A browser-held token can only be restricted by IP, or left with an empty allowlist. To protect a token used from a web app, have your backend (or a proxy you control) add the token and call validate server-side.

### Troubleshooting

| Message | Meaning and fix |
|---|---|
| `Caller IP '…' is not allowed … didn't identify its domain` | The allowlist has domain entries, but the request sent no signature and no hostname. Sign requests, or add the caller's IP. |
| `Caller '<host>' (IP '…') is not allowed …` | A hostname was sent but not proven: its DNS doesn't point at the connecting IP (typical behind a CDN or App Platform). Sign requests for that domain. |
| `Signed domain '<domain>' is not on this API token's allowlist` | The signature is valid, but the domain doesn't match any entry. Add it, or a matching wildcard. |
| `Invalid domain signature: No Ed25519 keys found at …` | The key document is missing, empty, unreachable, or served from a private address. Check the `.well-known` URL in a browser. |
| `Invalid domain signature: Signature does not match any key …` | The body sent differs from the body signed, the path or domain in the payload is wrong, or the private and published keys don't match. |
| `Invalid domain signature: … within 300 seconds …` | The caller's clock is off; sync it (NTP). |
| `Invalid domain signature: … replayed nonce` | A nonce was reused. Generate a new one for every request. |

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
| `npm run signing-key:generate -- <domain>` | Generate an Ed25519 key pair for [domain-signed validate requests](#signing-requests) |

> Existing databases created earlier with `prisma db push` need a one-time baseline: `npx prisma migrate resolve --applied 0_init`.

---

<a name="deploying-to-digitalocean"></a>

## ☁️ Deploying to DigitalOcean

### 1. Create the managed services
- **Managed PostgreSQL** with major version **16 or newer** (local Docker uses 16). Create an empty database and user.
- **Managed Valkey** (recommended; version 9, same region as the app). Without it the app falls back to per-instance, in-process rate limiting and nonce tracking, which is not shared across instances.
- Add your machine's IP to each cluster's **Trusted Sources** for the migration step.

### 2. Move your data
Copy schema, data, and migration history from your local database into the new, empty managed database:
```bash
TARGET_DATABASE_URL="postgresql://doadmin:PASSWORD@db-xxxx.db.ondigitalocean.com:25060/defaultdb?sslmode=require" \
  npm run db:transfer
```
- Use the **direct** connection string (port `25060`), not the connection pool.
- The script refuses non-empty targets, restores in a single transaction, verifies row counts, and keeps the dump in `backups/` (git-ignored — delete it when done; it contains password hashes).
- **Re-enter secrets after transferring.** Stored Stripe keys, the SMTP password, and MFA secrets are encrypted with the source environment's `ENCRYPTION_SECRET` (or `JWT_SECRET`). Either use the same value in production, or re-enter the Stripe and SMTP secrets under **Admin → Settings** after deploying (users with MFA would need to re-enroll).
- Starting fresh instead? Skip the transfer: the container applies migrations on boot, then run `npm run admin:create` locally with `DATABASE_URL` pointing at the managed database.

### 3. Deploy the app
The `Dockerfile` produces a minimal standalone Next.js server (non-root, health-checked at `/api/health`, runs `prisma migrate deploy` on start — set `RUN_MIGRATIONS=false` to disable).

- **App Platform:** fill in `.do/app.yaml`, then `doctl apps create --spec .do/app.yaml`.
- **Syncing App Spec:** Run `npm run do:pull-spec` to fetch the live DigitalOcean app spec into `.do/app.yaml`. A git pre-commit hook is configured to automatically pull and stage the latest `.do/app.yaml` on every commit.
- **Droplet / any Docker host:** `docker build -t daywalker-api . && docker run -p 3000:3000 --env-file .env.production daywalker-api` behind a TLS-terminating proxy.

### Production environment variables
| Variable | Required | Notes |
|---|---|---|
| `DATABASE_URL` | ✅ | Include `sslmode=require` for DigitalOcean |
| `JWT_SECRET` | ✅ | ≥ 32 random chars. The app refuses to issue/verify sessions without it |
| `ENCRYPTION_SECRET` | Recommended | Encrypts stored Stripe/SMTP/Twilio secrets; falls back to `JWT_SECRET`. Never rotate without re-saving settings |
| `WEBHOOK_SECRET` | ✅ for billing | Callers must send it as `x-webhook-secret`; the webhook is disabled when unset |
| `VALKEY_URL` | Recommended | `rediss://` TLS URL of DigitalOcean Managed Valkey (bound automatically in `.do/app.yaml`). `REDIS_URL` is accepted as a fallback |
| `NEXT_PUBLIC_APP_URL` | ✅ | Public base URL; used for email links and Stripe redirects |
| `CLIENT_IP_HEADER` | ✅ for allowlists | Trusted client-IP header from your edge (`do-connecting-ip` on App Platform). Token allowlists depend on it |
| `TRUST_PROXY_HOPS` | Optional | Proxies appending to `X-Forwarded-For` when no header is set (default `1`) |
| `DISABLE_SCHEDULED_MAINTENANCE` | Optional | `true` to turn off the built-in 6-hourly retention cleanup |

Stripe, SMTP, Twilio, and signup settings are configured in **Admin → Settings**, not environment variables.

### Stripe setup
1. In **Admin → Settings → Stripe**, save your secret key (`sk_test_…` for sandbox, `sk_live_…` for real charges) and click **Test Connection**.
2. In the Stripe Dashboard → Developers → Webhooks, add `https://<your-domain>/api/v1/webhooks/stripe` with events `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `customer.subscription.updated`, `customer.subscription.deleted`.
3. Paste the endpoint's signing secret (`whsec_…`) into Settings.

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

## 📡 API Endpoints Overview

Full request and response schemas are in the interactive docs at `/docs`.

| Method | Endpoint | Description | Auth |
|---|---|---|---|
| `POST` | `/api/v1/tokens/validate` | Token validation, allowlist check & per-minute / per-hour rate limits ([details](#-how-token-validation-works)) | Public (token in body) |
| `POST` | `/api/v1/auth/login` | Authenticate user / admin | Public |
| `POST` | `/api/v1/auth/login/mfa` | Second sign-in step with TOTP, SMS, or recovery code | MFA challenge token |
| `POST` | `/api/v1/auth/login/mfa/sms` | Text a sign-in code to the enrolled phone | MFA challenge token |
| `GET/POST` | `/api/v1/auth/signup` | Signup status (and `?service=` lookup) / create account | Public |
| `POST` | `/api/v1/auth/verify-email` | Confirm an email from the emailed link | Emailed token |
| `POST` | `/api/v1/auth/verify-email/resend` | Re-send the verification link | Public |
| `GET` | `/api/v1/auth/me` | Current profile and entitlements | Bearer / Cookie |
| `PATCH` | `/api/v1/auth/me` | Update own display name | Authenticated |
| `POST` | `/api/v1/auth/logout` | Terminate session (`{"all": true}` for all devices) | Authenticated |
| `POST` | `/api/v1/auth/password` | Change own password (requires current password) | Authenticated |
| `POST` | `/api/v1/auth/password/forgot` | Email a password reset link | Public |
| `POST` | `/api/v1/auth/password/reset` | Set password from reset / invite link | Emailed token |
| `GET/POST` | `/api/v1/auth/mfa` | Two-factor status; authenticator setup, enable, disable, recovery codes | Authenticated |
| `POST` | `/api/v1/auth/mfa/sms` | SMS two-factor: start, enable, send, disable, regenerate | Authenticated |
| `POST` | `/api/v1/billing/checkout` | Start Stripe Checkout for a tier / service | User session |
| `GET` | `/api/v1/services` | List registered services (non-admins see only live ones) | Authenticated |
| `POST` | `/api/v1/services` | Register a new service | Admin |
| `PATCH` | `/api/v1/services/:id` | Update service per-minute / per-hour limits and status (`ACTIVE`, `INACTIVE`, `ARCHIVED`, `DRAFT`, `TESTING`) | Admin |
| `DELETE` | `/api/v1/services/:id` | Deactivate/delete service | Admin |
| `GET` | `/api/v1/entitlements` | List user entitlements | Authenticated |
| `POST` | `/api/v1/entitlements` | Grant service access | Admin |
| `DELETE` | `/api/v1/entitlements` | Revoke service access | Admin |
| `GET` | `/api/v1/tokens` | List API tokens | Authenticated |
| `POST` | `/api/v1/tokens` | Issue new token (single-reveal secret) | Authenticated |
| `POST` | `/api/v1/tokens/:id/connect` | Verify a calling service's published key and add its domain to allowed callers | Token owner / Admin |
| `PATCH` | `/api/v1/tokens/:id` | Update token name and allowed callers (IPs, CIDR ranges, domains, wildcards) | Authenticated |
| `DELETE` | `/api/v1/tokens/:id` | Revoke API token | Authenticated |
| `POST` | `/api/v1/admin/users/:id` | Resend verification email / mark email verified | Admin |
| `POST` | `/api/v1/admin/users/:id/invite` | (Re)send invite or password reset email | Admin |
| `GET` | `/api/v1/admin/audit` | Query the audit log | Admin |
| `GET` | `/api/v1/admin/analytics/overview` | Aggregated usage & metrics | Admin |
| `GET` | `/api/v1/admin/status` | Integration health (`?refresh=1` bypasses the 60s cache) | Admin |
| `GET/POST` | `/api/v1/admin/settings/email` | SMTP settings & test email | Admin |
| `GET/POST` | `/api/v1/admin/settings/signup` | Turn public signup on or off | Admin |
| `GET/POST` | `/api/v1/admin/settings/twilio` | Twilio settings & connection test | Admin |
| `GET/POST` | `/api/v1/admin/settings/retention` | Retention periods & manual cleanup | Admin |
| `POST` | `/api/v1/webhooks/stripe` | Stripe billing events | `Stripe-Signature` |
| `POST` | `/api/v1/webhooks/provision` | Generic billing entitlement webhook | `x-webhook-secret` header |
| `GET` | `/api/health` | Liveness / DB readiness probe | Public |
| `GET` | `/api/docs` | OpenAPI 3.0 JSON specification | Public |
| `GET` | `/docs` | Interactive Swagger UI | Public |
