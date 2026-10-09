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

A multi-tenant API token issuance, entitlement management, validation, and analytics platform built with **Next.js App Router**, **Tailwind CSS**, **Prisma ORM**, **PostgreSQL**, and **Valkey**.

Designed specifically for securing monetized utilities, premium npm packages, and external microservices with sub-25ms validation and per-service sliding-window rate limiting.

---

## 🚀 Key Features

- **Role-Based Access Control (RBAC):** `ADMIN` (system configuration, rate limits, user entitlements, analytics) and `USER` (token management for entitled services).
- **Service Registry & Entitlements:** Register services with customized per-minute and per-hour sliding window rate limits. Users cannot issue tokens for services they are not explicitly entitled to.
- **Cryptographic Token Issuance:** Generates `srv_live_<entropy>` tokens, stored as SHA-256 digests in PostgreSQL, with single-reveal secret modal display.
- **High-Performance Validation API:** `POST /api/v1/tokens/validate` with atomic Valkey sliding-window counters, returning validation status, owner info, and rate-limit metadata.
- **Outage Resilience:** Seamless in-memory fallback for token caching and sliding windows if Valkey or PostgreSQL connections undergo maintenance or restart.
- **Admin Analytics Dashboard:** Aggregate validation throughput across 24h, 7d, 30d, and all-time windows with visual trend charts, most popular service detection, error/rate-limit hit rates, and token usage frequency leaderboards.
- **Public OpenAPI 3.0 / Swagger UI:** Interactive documentation at `/docs` and `/api/docs`.
- **Stripe Billing:** Self-service tier upgrades through Stripe Checkout (subscriptions or one-time), with access granted only after a signature-verified Stripe webhook confirms payment, and downgrades when subscriptions end.
- **Billing Webhook Provisioning:** `POST /api/v1/webhooks/provision` (shared-secret authenticated) for other checkout platforms to grant and revoke entitlements.
- **Account Security:** Two-factor authentication (TOTP + recovery codes), password reset by email, email invites, revocable sessions ("sign out everywhere"), login rate limiting, and a full audit log.
- **Provider-agnostic Email:** SMTP settings (host, port, TLS, credentials, sender) stored encrypted in the database and managed by admins — switch providers without code changes.
- **Data Retention:** Usage and audit logs are pruned automatically on admin-configurable schedules.

---

## 🧱 Tech Stack

| Layer | Technology | Purpose |
|---|---|---|
| Runtime | [Node.js](https://nodejs.org/) 24 LTS | Pinned via `.nvmrc`, `.node-version`, `engines`, and the Docker image |
| Framework | [Next.js](https://nextjs.org/) 15 (App Router) | UI pages, API route handlers, middleware, standalone server output |
| UI | [React](https://react.dev/) 19, [Tailwind CSS](https://tailwindcss.com/) 4, [Lucide](https://lucide.dev/) icons | Dashboard and admin console |
| State | [Zustand](https://zustand-demo.pmnd.rs/) | Client-side dashboard and settings state |
| Language | [TypeScript](https://www.typescriptlang.org/) 5.9 (strict) | End-to-end type safety |
| Database | [PostgreSQL](https://www.postgresql.org/) 16+ | Users, tiers, services, tokens, usage and audit logs |
| ORM & Migrations | [Prisma](https://www.prisma.io/) 6 | Typed queries and versioned migrations (`prisma migrate`) |
| Cache & Rate Limiting | [Valkey](https://valkey.io/) 9 via [iovalkey](https://github.com/valkey-io/iovalkey) | Sliding-window rate limits (in-memory fallback if Valkey is down) |
| Authentication | [jose](https://github.com/panva/jose) (JWT), [bcryptjs](https://github.com/dcodeIO/bcrypt.js), built-in RFC 6238 TOTP, [qrcode](https://github.com/soldair/node-qrcode) | Sessions, password hashing, two-factor enrollment |
| Payments | [Stripe](https://stripe.com/) (`stripe` 23) | Checkout sessions, subscriptions, signed webhooks |
| Email | [Nodemailer](https://nodemailer.com/) 10 over SMTP | Invites and password resets via any SMTP provider (e.g. Resend) |
| API Docs | [Swagger UI](https://swagger.io/tools/swagger-ui/) (`swagger-ui-react`) | Interactive OpenAPI 3.0 docs at `/docs` |
| Testing | Node.js test runner + [tsx](https://tsx.is/) | Unit, integration, and end-to-end tests against a dedicated test database |
| Deployment | Docker (multi-stage, non-root), DigitalOcean App Platform & Managed PostgreSQL | Production hosting, health checks, migrations on boot |

---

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
Invites and password resets need SMTP. As an admin, open **Settings → Email (SMTP)**, enter your provider's details, and click **Test**. Example for [Resend](https://resend.com):

| Field | Value |
|---|---|
| Host | `smtp.resend.com` |
| Port | `2465` with **Implicit TLS** on (or `587` with it off) |
| Username | `resend` |
| Password | your Resend API key |
| From email | an address on a domain you've verified in Resend |

---

## 🔐 Security Model

- **Sessions** are 7-day HttpOnly JWT cookies that are re-validated against the database on every API call: deleted users, role changes, password changes/resets, MFA changes, and "Sign out of all devices" revoke existing sessions immediately.
- **Two-factor (TOTP)** is available to every user and strongly recommended for admins. Ten single-use recovery codes are issued on enrollment; codes cannot be replayed.
- **Brute-force protection:** sign-in, MFA, password change, and password-reset endpoints are rate limited per IP and per account. Behind a proxy, set `CLIENT_IP_HEADER` (or `TRUST_PROXY_HOPS`) so client IPs can't be spoofed.
- **API token allowlists** are verified from headers only. Entries can be IP addresses, CIDR ranges, domains, or wildcard domains (`*.myapp.com`). IP and CIDR entries are compared with the caller's real connecting IP from the edge (`CLIENT_IP_HEADER`). A domain or wildcard entry needs a *proven* hostname, since a hostname in a header is only a claim:
  - **Domain-signed requests** (works on any host, CDN, or serverless platform): the caller signs each request with an Ed25519 key and publishes the public key at `https://<domain>/.well-known/daywalker-keys.json`. Signatures cover the method, path, domain, timestamp, a single-use nonce, and the body's SHA-256, so they can't be replayed or altered. Generate a key with `npm run signing-key:generate -- <domain>`; the dashboard has a ready-made Node.js helper.
  - **DNS**: the hostname in `Origin`, `Referer`, or `X-Caller-Origin` resolves to the connecting IP. This fails when the caller sits behind a CDN, load balancer, or shared egress, because its DNS points somewhere other than its outbound IP; use signing instead.
- **Content-Security-Policy** with per-request script nonces, `frame-ancestors 'none'`, HSTS, and related headers on every page.
- **Audit log** (**Admin → Audit Log**) records sign-ins (including failures), account security changes, billing events, and every admin mutation. Secrets are never written to it.
- **Secrets at rest:** passwords use bcrypt; API tokens, client secrets, and reset links are stored as SHA-256 hashes; Stripe/SMTP credentials and MFA secrets are AES-256-GCM encrypted with `ENCRYPTION_SECRET`.

---

## 🗄️ Database Migrations

Schema changes are managed with Prisma Migrate (`prisma/migrations`, committed to git).

| Command | Purpose |
|---|---|
| `npm run db:migrate -- --name <change>` | Create & apply a new migration in development after editing `schema.prisma` |
| `npm run db:deploy` | Apply pending migrations (production / CI). Runs automatically when the Docker container starts |
| `npm run db:status` | Show applied / pending migrations |
| `npm run db:reencrypt -- --old-secret <OLD> --new-secret <NEW>` | Re-encrypt database secrets (MFA, SMTP, Stripe) after rotating `ENCRYPTION_SECRET` |
| `npm run maintenance:prune` | Run data-retention cleanup once (also runs automatically every 6 hours in production) |

> Existing databases created earlier with `prisma db push` need a one-time baseline: `npx prisma migrate resolve --applied 0_init`.

---

## ☁️ Deploying to DigitalOcean

### 1. Create the managed services
- **Managed PostgreSQL** with major version **16 or newer** (local Docker uses 16). Create an empty database and user.
- **Managed Valkey** (recommended; version 9, same region as the app). Without it the app falls back to per-instance, in-process rate limiting, which is not shared across instances.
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
| `ENCRYPTION_SECRET` | Recommended | Encrypts stored Stripe keys; falls back to `JWT_SECRET`. Never rotate without re-saving settings |
| `WEBHOOK_SECRET` | ✅ for billing | Callers must send it as `x-webhook-secret`; the webhook is disabled when unset |
| `VALKEY_URL` | Recommended | `rediss://` TLS URL of DigitalOcean Managed Valkey (bound automatically in `.do/app.yaml`). `REDIS_URL` is accepted as a fallback |
| `NEXT_PUBLIC_APP_URL` | ✅ | Public base URL; used for email links and Stripe redirects |
| `CLIENT_IP_HEADER` | Recommended | Trusted client-IP header from your edge (`do-connecting-ip` on App Platform) |
| `TRUST_PROXY_HOPS` | Optional | Proxies appending to `X-Forwarded-For` when no header is set (default `1`) |
| `DISABLE_SCHEDULED_MAINTENANCE` | Optional | `true` to turn off the built-in 6-hourly retention cleanup |

Stripe and SMTP credentials are configured in **Admin → Settings**, not environment variables.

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

---

## 📡 API Endpoints Overview

| Method | Endpoint | Description | Auth |
|---|---|---|---|
| `POST` | `/api/v1/auth/login` | Authenticate user / admin | Public |
| `GET` | `/api/v1/auth/me` | Current profile and entitlements | Bearer / Cookie |
| `POST` | `/api/v1/auth/logout` | Terminate session (`{"all": true}` for all devices) | Authenticated |
| `POST` | `/api/v1/auth/login/mfa` | Second sign-in step with TOTP / recovery code | MFA challenge token |
| `PATCH` | `/api/v1/auth/me` | Update own display name | Authenticated |
| `POST` | `/api/v1/auth/password` | Change own password (requires current password) | Authenticated |
| `POST` | `/api/v1/auth/password/forgot` | Email a password reset link | Public |
| `POST` | `/api/v1/auth/password/reset` | Set password from reset / invite link | Emailed token |
| `GET/POST` | `/api/v1/auth/mfa` | Two-factor status, setup, enable, disable, recovery codes | Authenticated |
| `POST` | `/api/v1/billing/checkout` | Start Stripe Checkout for a tier / service | User session |
| `POST` | `/api/v1/admin/users/:id/invite` | (Re)send invite or password reset email | Admin |
| `GET` | `/api/v1/admin/audit` | Query the audit log | Admin |
| `GET/POST` | `/api/v1/admin/settings/email` | SMTP settings & test email | Admin |
| `GET/POST` | `/api/v1/admin/settings/retention` | Retention periods & manual cleanup | Admin |
| `POST` | `/api/v1/tokens/validate` | High-speed token validation & rate limit check | Public |
| `GET` | `/api/v1/services` | List registered services | Authenticated |
| `POST` | `/api/v1/services` | Register a new service | Admin |
| `PATCH` | `/api/v1/services/:id` | Update service rate limits | Admin |
| `DELETE` | `/api/v1/services/:id` | Deactivate/delete service | Admin |
| `GET` | `/api/v1/entitlements` | List user entitlements | Authenticated |
| `POST` | `/api/v1/entitlements` | Grant service access | Admin |
| `DELETE` | `/api/v1/entitlements` | Revoke service access | Admin |
| `GET` | `/api/v1/tokens` | List API tokens | Authenticated |
| `POST` | `/api/v1/tokens` | Issue new token (single-reveal secret) | Authenticated |
| `PATCH` | `/api/v1/tokens/:id` | Update token name and allowed callers (IPs, CIDR ranges, domains) | Authenticated |
| `DELETE` | `/api/v1/tokens/:id` | Revoke API token | Authenticated |
| `GET` | `/api/v1/admin/analytics/overview` | Aggregated usage & metrics | Admin |
| `POST` | `/api/v1/webhooks/stripe` | Stripe billing events | `Stripe-Signature` |
| `POST` | `/api/v1/webhooks/provision` | Generic billing entitlement webhook | `x-webhook-secret` header |
| `GET` | `/api/health` | Liveness / DB readiness probe | Public |
| `GET` | `/api/docs` | OpenAPI 3.0 JSON specification | Public |
| `GET` | `/docs` | Interactive Swagger UI | Public |
