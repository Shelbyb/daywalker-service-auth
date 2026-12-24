# Changelog

All notable changes to this project are recorded here, one section per platform-revamp phase or merged pull request. Newest first.

## License service in the platform app

- The license service (formerly `apps/license-api`, a separate Fastify and Drizzle service) now runs inside the platform app and is served at `/v1/*`. Its data moved to Prisma `license_*` tables. The old license tables are dropped by the migration `20261224120000_license_service_port`; nothing in the platform read them.
- Signing keys and the webhook encryption key are read from Secrets Manager (`daywalker/license/*`), not environment variables.
- Admin > Licenses: create accounts, products and API keys; create licenses; review devices; create activation keys; remove seats; sign out all devices; revoke.
- Fixed: re-activating a device no longer revokes the refresh token it was just issued.

## Release pipeline: approval-gated tag and deploy

- `release.yml` is the only deploy path. A merge to `main` runs the unit tests, then waits for approval in the `release` environment to create the tag and GitHub release from the changelog. A second approval in the `production` environment deploys that tag.
- Removed the separate Deploy, Promote platform admin and Set public signup workflows. `npm run admin:create` and the Settings page cover them.
- `/api/v1/status` includes a numeric `level` (1 operational, 2 degraded, 3 down). The README status badge uses it to show green, orange and red.

## Public repository cleanup, badges and first-time setup guide

- Badges in the README come from Badgesmith (`badge.daywalker.dev`) in the gradient style, and include a live CI status badge.
- `docs/getting-started.md`: a step-by-step setup guide for first-time contributors and operators.
- Removed internal operations material (the AWS runbook, the migration plan and the staging teardown workflow). The AWS account ID is read from the `AWS_ACCOUNT_ID` repository variable in the workflows.
- `.npmrc` no longer routes `@fortawesome` to the Pro registry, so a fresh `npm install` works without a token.
- Removed the unused coverage-gist step from CI and the unused `@aws-sdk/client-elastic-load-balancing-v2` and `ts-node` dependencies. `@types/node` follows Node 26.
- Documented `LEASE_SIGNING_PRIVATE_KEY` in `.env.example`.

## Production on AWS and documentation refresh

- Production now runs on AWS (ECS Fargate, RDS PostgreSQL, ElastiCache Valkey, CloudFront, ALB), managed by Terraform stacks in `infra/` and deployed by GitHub Actions. See the deployment section of the README.
- Admin → Settings: one tab per Stripe webhook endpoint (platform and Connect), each with its URL, events and signing secret. The Connect signing secret is stored separately in Secrets Manager.
- Vendor SMTP and Twilio credentials share one secret (`daywalker/vendors`).
- Public signup is controlled by the `signup_enabled` setting, changed on the Settings page (Public Signup card).
- README deploy section, Stripe setup and environment notes rewritten for AWS. The migration plan is marked complete.

## ElastiCache Valkey for the platform stack (infra/platform)

- `infra/platform/elasticache.tf`: Valkey replication group (2 nodes, multi-AZ, TLS and at-rest encryption, auth token), its subnet group, security group limited to app tasks, and the connection URL in Secrets Manager as `daywalker/<env>/valkey-url`.
- `infra/platform/database.tf`: the database VPC ingress rule moved to its own resource so it no longer conflicts with the app access rule in `compute.tf`.

## Edge certificate validation fix (infra/edge)

- `infra/edge/certificates.tf`: the ACM validation record `for_each` now keys on the known domain names instead of values that only exist after apply, so `terraform plan` works before the first apply. No change to the resources created.
- Staging edge stack applied: CloudFront, ALB, certificates, Secrets Manager edge secret, and DNS for `auth-staging.daywalker.host` and `*.daywalker.host`.

## Licensing hardening: encryption, offline window, placeholder previous edge secret

- `src/lib/license-token.ts`: the signed token is wrapped in a JWE (`dir`, A256GCM) with `LICENSE_PAYLOAD_KEY`. Tokens that aren't encrypted are refused.
- Offline window: a token's `exp` is capped at `LICENSE_MAX_OFFLINE_DAYS` (default 30) after issue.
- `infra/edge/`: `EDGE_SECRET_PREVIOUS` is never empty. Until a rotation sets it, a generated placeholder is stored, so Fargate doesn't reject an empty secret. The load balancer rule for the previous secret is always present.
- `docs/licensing.md`: encryption, offline window, endpoint table, configuration.
- Tests: `src/tests/license-token.test.ts` covers the encrypted format, the offline cap, and a re-encrypted forgery.
- Not in this change: UUID primary keys, the unique-user warnings and quota notices, and the device-limit notifications.

## Licensing endpoints: refresh, devices, keys and limit status

- Schema and additive migration `20261220330000_license_devices`: `license_devices` (hashed device ids), and `licenses.maxDevices` and `licenses.enforceLimits`.
- `POST /api/v1/licenses/refresh`: the daily check. Issues a fresh token from the database's current entitlements. Expired tokens are refused.
- `POST /api/v1/licenses/devices` activates a device. At a limit the license enforces, it returns 409 `device_limit_reached` with renew and remove links.
- `DELETE /api/v1/licenses/devices/:deviceId` removes a device.
- `GET /.well-known/license-keys.json` publishes the public keys.
- Every license response includes `limits`, for example `{"devices": {"max": 3, "current": 1, "enforced": false}}`.
- All license endpoints use the application's bearer token.
- Tests: `src/tests/licenses.test.ts` (device id hashing added).
- Not yet: payload encryption, the offline cap, usage warnings and quota notices, and UUID primary keys. See the discussion in the reply.

## Bearer tokens for license endpoints

- Schema and additive migration `20261220320000_client_bearer_tokens`: `client_bearer_tokens` stores the SHA-256 hash of each token, its expiry and revocation.
- `POST /api/v1/licenses/token`: exchanges the application's client credentials (with the `licenses:validate` scope) for a 15-minute bearer token (`dwb_...`).
- `POST /api/v1/licenses/validate` now requires `Authorization: Bearer`. The bearer identifies the application; a different `applicationUuid` gets 403.
- `src/lib/client-bearer.ts`: issue, parse and resolve bearer tokens. Revoked, expired, or inactive credentials and applications are refused.
- Tests: `src/tests/client-bearer.test.ts`.

## License service rebuild: apps/license-api and shared packages

- Replaces the earlier licensing layer with the multi-tenant design: `apps/license-api` (Fastify, Drizzle, Postgres), `packages/license-tokens` (public-key verification only), `packages/server-sdk`, and `packages/desktop-sdk`.
- Vendor writes (secret key): customers, licenses (upsert with epoch rules), license keys, revoke, logout-everywhere, device deactivation, web check, introspection, webhook endpoints.
- Desktop (publishable key to activate, refresh token to refresh): activation with seat cap and idempotent re-activation, rotation, `refresh_reused`, `device_mismatch`, `license_inactive`.
- Entitlements are EdDSA JWS with `typ: ent+jwt`; the desktop SDK verifies before saving and keeps the Keychain interface separate.
- Webhooks: outbound signed deliveries with retries; inbound verified by HMAC with a five-minute tolerance and replay protection.
- Operator CLI and a docker-compose Postgres. Tests run against Postgres: 48 pass.
- Removed the old `/api/v1/licenses/*` routes, the `/.well-known/license-keys.json` route, and their libraries and tests. The Prisma license tables remain until a drop migration is approved.

## License data model and validate endpoint

- Schema and additive migration `20261220310000_licenses`: `licenses` (buyer, type, status, revocation) and `license_entitlements` (one per application: expiry and feature keys).
- `src/lib/licenses.ts`: `issueLicense` stores the rows and signs the token; `validateLicense` verifies the signature and dates, then checks revocation in the database.
- `POST /api/v1/licenses/validate` takes `{ token, applicationUuid?, feature? }` and returns `valid`, a reason when not valid, and the application's expiry and whether `feature` is granted.
- Tests: `src/tests/licenses.test.ts`.
- Not yet: refresh, devices, JWKS endpoint, and issuing on checkout.

## Feature identifiers for licenses

- `docs/licensing.md`: limits (devices, unique users, requests) are optional and advisory; only expiration is required. Adds the feature catalogue (display text for buyers, `key` for the application), identifier rules, the `<application UUID>:<key>` license form, and a full decoded example payload.
- `src/lib/license-features.ts`: validates feature keys (1 to 80 characters, up to 4 `:` segments, lowercase), builds and parses the license feature id.
- Tests: `src/tests/license-features.test.ts`.
- No database model for the catalogue yet; that's the next step.

## License tokens: design and signing

- `docs/licensing.md`: how licenses work. Signed Ed25519 tokens, a daily check that doesn't depend on time of day, expiry as the offline cutoff, device limits with renewal and removal links, short-lived trial licenses, bundles with per-application expiry and features, and the build order.
- `src/lib/license-token.ts`: issues and verifies license tokens with `jose`, EdDSA only. Key rotation keeps old keys verify-only. Publishes public keys (JWKS) without private parts.
- Verification rejects a bad signature, unknown key, other algorithms, wrong issuer or audience, expired and not-yet-valid tokens.
- Tests: `src/tests/license-token.test.ts`.
- No database model or endpoints yet; those are the next steps in the design.

## VPC, ECS Fargate and RDS Terraform

- `infra/network/`: VPC across 2 or 3 AZs, public and private subnets, NAT (shared for staging, per AZ for production), and interface endpoints for ECR, Secrets Manager, CloudWatch Logs and STS, plus an S3 gateway endpoint.
- `infra/platform/`: ECR repository with scan-on-push and immutable tags, ECS Fargate cluster and service with circuit-breaker rollback and CPU autoscaling, an app task definition that reads `EDGE_SECRET` and `DATABASE_URL` from Secrets Manager, and PostgreSQL 16 RDS (encrypted, SSL forced, private).
- The task role is an input variable, so no role ARN is committed.
- Validated with `terraform validate` on all stacks; not planned or applied to AWS yet.

## Remove unused origin daily-count table

- Drops `origin_check_daily`, left unused by the per-request origin log. This is the one destructive migration here, at the owner's request; the usual rule for additive-only migrations doesn't apply to it.
- Origin checks are stored in `origin_check_events` (unchanged).

## Edge Terraform stack

- `infra/edge/` builds the CloudFront distribution for the platform and hosted pages, an ALB that only the CloudFront managed prefix list can reach, and an edge secret in Secrets Manager (`daywalker/edge/<env>`).
- The load balancer refuses requests without the edge header (403) and forwards only with the current or previous secret, so rotation needs no downtime.
- CloudFront uses the `AllViewer` origin request policy so the viewer `Host` reaches the app, and `CachingDisabled` so the app controls caching.
- DNS: platform host and `*.daywalker.host` point at CloudFront. Certificates are DNS-validated; the CloudFront certificate is in us-east-1.
- Runbook for apply and secret rotation in `infra/README.md`. Validated with `terraform validate`; not yet planned or applied to AWS.
- The app still needs `EDGE_SECRET` and `EDGE_SECRET_PREVIOUS` set from this secret, which the ECS stack will provide.

## Request origin verification and logging

- `verifyRequestOrigin` in `src/lib/request-origin.ts` checks an edge secret, that the connection came from a CloudFront address, the host (exact, or a single-label wildcard such as `*.daywalker.host`), that a customer domain is a CNAME to our distribution, and a signed service-to-service request. Each check is reported separately.
- CloudFront addresses come from AWS's published `ip-ranges.json` (services `CLOUDFRONT` and `CLOUDFRONT_ORIGIN_FACING`), cached for a day. After a failed fetch there is a five-minute back-off, so AWS being unreachable doesn't slow requests.
- Service calls sign method, path, time, nonce and body with `SERVICE_SECRET`. Timestamps must be within 5 minutes. Nonces are single-use in Valkey, and the check fails closed if Valkey is down.
- Every `/api/` request is checked in the proxy and recorded, never refused. Each record holds the claimed host, the claimed IP, the verified IP, the route path, the outcome and the failing checks. Records go to a Valkey list, are moved to Postgres every 5 minutes, go straight to Postgres if Valkey is down, and stay in Valkey if Postgres is failing. Table `origin_check_events`, kept 90 days.
- Applications have `enforceOrigin` (default off). `enforceApplicationOrigin` refuses failed requests only for applications that turn it on. No public REST endpoint calls it yet.
- Admin dashboard at Admin → Origin Checks, with totals, failing checks and daily counts. API: `GET /api/v1/admin/origin-checks?days=`.
- Idempotency keys for unauthenticated requests are scoped by the trusted client IP, not raw `X-Forwarded-For`.
- New environment variables, documented in `.env.example`: `EDGE_SECRET`, `EDGE_SECRET_PREVIOUS`, `EDGE_SECRET_HEADER`, `SERVICE_SECRET`, `SERVICE_SECRET_PREVIOUS`.
- Migrations: `20261220270000_origin_checks` added `applications.enforceOrigin` and an `origin_check_daily` table that this change no longer uses. Dropping that table needs a separate, reviewed migration, since migrations here must be additive. `20261220280000_origin_check_events` adds the event table.
- Not yet wired into the hosted and API routes' behaviour beyond logging. Design in `docs/request-identity.md`.
- Tests: `src/tests/request-origin.test.ts` and `src/tests/origin-events.test.ts`.

## Client IP from the trusted edge only

- Idempotency keys for unauthenticated requests are scoped by the same resolved client IP as rate limits. They no longer read raw `X-Forwarded-For`, which a caller could set to choose its own scope.
- Tests for `resolveClientIp`, `resolveTrustedClientIp`, and idempotency scope in `src/tests/client-ip.test.ts`.
- Open: `resolveClientIp` still falls back to `X-Real-IP`, which a caller can set. Removing that fallback changes rate-limit behavior when no proxy header is configured, so it is left for a decision.

## Consent and monthly unique users

- Signed-in users are counted once a month by a hash of their account ID, keyed to the application, whether they accept or decline. No cookie is set for them.
- Anonymous visitors who accept get the cookie identifier, or a fingerprint identifier when the platform admin toggle and the application setting allow it and the SDK sends a valid hash. Declined or not-given answers store and count nothing.
- `consent` is optional on `POST /api/v1/consent/identify`; omitted means not given.
- Fail-open counting when Valkey is down, unchanged.
- Design in `docs/consent-unique-users.md`. Privacy policy draft updated in `docs/privacy-policy.md`; fingerprinting is off by default and must be updated before any region turns it on. Needs lawyer review.
- Tests: account and fingerprint identifiers in `src/tests/consent.test.ts`.

## Custom domains on per-domain CloudFront distributions

- `POST .../hosted/domain/activate` creates a CloudFront distribution for a verified domain, once. It has the domain as its only alias, the domain's ACM certificate, and the hosted load balancer as its origin. The response gives the CNAME target. The domain is `ACTIVE` once CloudFront reports the distribution `Deployed`.
- `DELETE .../hosted/domain` disables the distribution and removes its alias.
- Configuration: `HOSTED_ORIGIN_DOMAIN`. Details, IAM, quotas and costs are in `docs/hosted-domains.md`.
- Schema: `applications.customDomainDistributionId` and `customDomainCloudfrontDomain`, added by the additive migration `20261220260000_hosted_cloudfront`.
- Removes the ALB-with-SNI code from the previous release.
- Tests: distribution creation with the alias and certificate, activation only after deployment, and disabling on removal, against fake clients.

## Custom domains go live on the hosted load balancer

- `POST /api/v1/applications/:id/hosted/domain/activate` adds a verified domain's certificate to the HTTPS listener on the hosted load balancer (SNI) and marks the domain `ACTIVE`. It returns the CNAME the owner should create. Calls are idempotent. The domain must be `VERIFIED` with an `ISSUED` certificate, otherwise the call returns `409` or `400`.
- `DELETE .../hosted/domain` takes the certificate off the listener before clearing the domain, so the domain stops being served.
- The listener holds 25 certificates by default. Past that the activation returns `503`.
- Configuration: `HOSTED_ALB_LISTENER_ARN`, `HOSTED_ALB_DNS_NAME`. Details and the migration path to per-domain CloudFront are in `docs/hosted-domains.md`.
- Tests: adding and removing certificates, the listener limit, and activation gating against fake AWS clients.

## Certificates for custom domains

- Once a custom domain is verified, `POST /api/v1/applications/:id/hosted/domain/certificate` requests an ACM certificate for it, in `us-east-1` (required for CloudFront). The request is made once per domain: repeat calls return the same certificate.
- The response includes the DNS CNAME the owner publishes to validate the certificate, and ACM's status (`PENDING_VALIDATION`, `ISSUED`, …). `GET` on the same path returns the status without requesting anything.
- Requests need the owner's plan to include custom domains (or an administrator).
- The domain doesn't serve hosted pages yet. Attaching it to CloudFront and setting it `ACTIVE` is the next step.
- Schema: `applications.customDomainCertificateArn`, added by the additive migration `20261220250000_hosted_certificates`.
- Tests: the ACM request with an idempotency token, validation record parsing, no certificate before verification, and no second certificate.

## Own checkout and order-complete pages

- `/store/:uuid/checkout?planId=…&interval=…`: a review step for a plan (name, price, trial, cancellation note), with **Continue to payment**. Payment entry stays on Stripe. Signed-out buyers see the sign-in form instead. A cancelled payment comes back here with a notice.
- `/store/:uuid/complete`: thanks the buyer and links back to the storefront. It doesn't read the Stripe session; the subscription is confirmed by webhook.
- Checkout sessions now return buyers to these pages (`success_url` and `cancel_url`) instead of the platform's global `/checkout/*` paths, which don't exist.
- The storefront editor's preview has tabs for the storefront, checkout and order-complete pages, showing the draft branding. Nothing is saved from the preview.
- Shared views: `src/components/storefront/OrderViews.tsx`.
- Not in this change: payment fields on our own page (Stripe Elements). Payment entry stays on Stripe.

## Storefront editor with live preview

- New owner page at `/applications/:id/storefront`. It edits the display name and the two colors, and shows the storefront as it will look as you type.
- Nothing is saved until **Save changes**, which uses the existing `PUT /api/v1/applications/:id/branding`. Invalid colors are flagged and can't be saved.
- The preview is inert, so clicks in it (such as checkout) don't run.
- Not in this change: a preview of the checkout and order-complete pages. The storefront has no such pages yet; they come next.

## Service quotas counted in Valkey

- Monthly and hourly request counts for an application plan live in Valkey, one counter per subscriber, application, month and hour. The month counter expires after 40 days and the hour counter after 2 hours.
- A counter goes up only after a validation has succeeded, so denied requests and requests stopped by the rate limit don't use up quota.
- If Valkey is unavailable, the counts come from the usage log, as before.
- Requests allowed in parallel can overshoot a limit by the number in flight.
- Tests: counters per subscriber, application, month and hour, with expiry; a no-op for services without an application.

## Storefront styles for embeds

- The storefront stylesheet is published at `/embed/storefront.css`, so sites that embed a storefront can load the same styles as the hosted page: `<link rel="stylesheet" href="https://auth.daywalker.dev/embed/storefront.css">`. Creators override the `--sf-primary` and `--sf-accent` custom properties or add their own rules.
- The copy in `public/embed/` must match `src/components/storefront/storefront.css`. A test fails when they drift.
- Not in this change: a sign-in form for embeds. Buyers on embedded storefronts still sign in on the hosted page.

## Logo blur placeholders and priority loading

- When a logo is confirmed, the server makes a tiny blurred WebP (8 pixels wide) and stores it as `app_branding.logoBlurDataUrl`. The storefront shows it while the logo loads. If the image can't be decoded, the logo is still saved, just without a placeholder.
- Hosted storefront logos load with priority, since they sit at the top of the page.
- Embeds still get a plain `<img>`. They don't use the placeholder.
- Schema: `app_branding.logoBlurDataUrl`, added by the additive migration `20261220240000_logo_blur_placeholder`.
- Adds `sharp` as an explicit dependency (it was already installed as a transitive one).
- Tests: placeholder for a PNG, and null for invalid bytes.

## Custom domains for hosted pages: owner setup and DNS verification

- Owners of a premium plan (`Tier.customDomains`) can point hosted pages at their own domain: `PUT /api/v1/applications/:id/hosted/domain` with `{ domain }`. Administrators can set it for any application. Free plans get `402`.
- The response gives the TXT record to publish: `_daywalker-verify.<domain>` with a random value.
- `POST /api/v1/applications/:id/hosted/domain/verify` looks the record up. A match moves the domain from `PENDING` to `VERIFIED`. The domain serves hosted pages only once it is `ACTIVE`, which is set after the certificate and routing exist (not in this change).
- `DELETE /api/v1/applications/:id/hosted/domain` removes the domain.
- Domains under `daywalker.host` and `daywalker.dev`, invalid hostnames, and domains already claimed by another application are refused.
- Tests: TXT matching across chunks, plan gating, ownership, reserved names, duplicates, and verification with a stubbed DNS lookup.

## SMS second factor on the hosted sign-in page

- The sign-in form on hosted storefront pages (`/store/:uuid`) now offers a texted code as well as the authenticator app, when the buyer has SMS enabled and SMS is configured. It uses the same routes as `/login`: `POST /api/v1/auth/login/mfa/sms` to send and `POST /api/v1/auth/login/mfa` with `method: "sms"` to verify.
- Buyers choose between the two methods when both are enrolled. An expired challenge sends them back to the password step.
- No API or schema change.

## Tests for the admin service-link endpoint

- Covers `PUT /api/v1/applications/:id/service`, which had no tests: anonymous callers get 401, non-admin owners get 403 even for their own application, unknown applications get 404, a malformed `serviceId` gets 400, and an administrator can link a service but not move it to a second application (409). `serviceId: null` unlinks every service.
- No behavior change.

## CORS for consent endpoints and allowed sites

- Applications have a list of allowed sites (`allowedOrigins`), set by the owner or an administrator with `PUT /api/v1/applications/:id/origins`. Origins must be https (or http://localhost for development), with no path or wildcard. Up to 20.
- `GET /api/v1/consent/config` and `POST /api/v1/consent/identify` send CORS headers only to origins on that list. `identify` allows credentials, so the visitor cookie can be sent cross-site. Preflight (`OPTIONS`) is handled for both.
- Unregistered origins get no CORS headers and the browser blocks the call.
- Schema: `applications.allowedOrigins`, added by the additive migration `20261220220000_application_allowed_origins`.
- Tests: origin validation and reflection only for listed origins.

## Consent settings, consent-gated visitor counts, and privacy policy

- Consent form settings at three levels: platform (administrators), account and application. Each level sets whether the form is on, its text, whether fingerprinting is offered, and the regions where it's hidden. Administrators can turn it off for everyone with the platform switch.
- `GET /api/v1/consent/config` (public): what the SDK or a hosted page shows for an application and region.
- `POST /api/v1/consent/identify` (public): records a visitor's answer. Accepting sets a monthly first-party `sa_vid` cookie and counts the visitor once for the month. Declining, or a form that's off for the region, issues no identifier and counts nothing.
- `GET`/`PUT /api/v1/consent/settings` (authenticated): read and change a level. Platform changes are administrator-only; account changes are the account or an administrator; application changes are the owner or an administrator. Changes are audited by field name.
- Visitor counts use a HyperLogLog in Valkey, expiring after 45 days. If Valkey is down, the count is skipped and nothing is stored elsewhere.
- `docs/privacy-policy.md`: a draft that describes these behaviors, for legal review.
- Not in this change: fingerprint issuance (the setting exists, but no fingerprint is generated), cross-origin access for embeds (CORS on `identify` needs an explicit allowlist), the SDK's injected script (in the other repo), and the analytics dashboard.
- Schema: `consent_configs`, added by the additive migration `20261220210000_consent_settings`.
- Tests: resolution order, platform kill switch, region matching, fingerprint gating, cookie attributes and month-end expiry.

## Email one-time codes as a sign-in option

- Profile item: email is now a second sign-in method, an alternative to the authenticator app. A user turns it on in settings with their password (`POST /api/v1/auth/mfa` with `action: "email-enable"` or `"email-disable"`). `GET /api/v1/auth/mfa` reports `emailMfaEnabled`.
- At sign-in, `POST /api/v1/auth/login` lists `"email"` in `mfaMethods` for these accounts. `POST /api/v1/auth/login/mfa/email` with `{ mfaToken }` emails a six-digit code, rate-limited to 3 sends per 10 minutes.
- `POST /api/v1/auth/login/mfa` with `{ mfaToken, code, method: "email" }` completes sign-in. Clients must send `method: "email"`, because an email-only account otherwise falls through to the SMS and recovery-code path.
- Codes expire after 10 minutes, work once, and lock after 5 wrong guesses. Only a salted SHA-256 hash is stored.
- Schema: `users.emailMfaEnabled` and the `email_mfa_codes` table, added by the additive migration `20261220200000_email_mfa`.
- Not in this change: email as a second factor on top of the app (not requested), and passkeys.
- Tests: single use, wrong-guess counting, lockout, expiry, and format checks.

## Vendor credentials in Secrets Manager

- Admin item 4: the SMTP password and the Twilio auth token are stored only in AWS Secrets Manager, as `daywalker/email/smtp-password` and `daywalker/twilio/auth-token`. Saving either writes the secret and removes any database copy. Audit entries name the field, never the value.
- Email sending and SMS verification read the credential from Secrets Manager. A missing or unreadable secret reads as not configured, so SMS stays off and SMTP sends without a password. Nothing falls back to the database.
- Non-secret vendor settings stay in the database: SMTP host, port, TLS mode, username and sender; Twilio account SID and Verify service SID; and the enabled flags. Retention (`usage_log_retention_days`, `audit_log_retention_days`) and signup (`signup_enabled`) hold no credentials and are unchanged.
- Deploy notes: the app's IAM role needs `secretsmanager:CreateSecret` and `secretsmanager:PutSecretValue` on `daywalker/email/*` and `daywalker/twilio/*`. After deploying, re-save the SMTP password and Twilio auth token in Admin → Settings, because existing database copies aren't migrated. Until then SMS is refused and SMTP sends without a password.
- Tests: storing a credential removes the old database copy, reads return null when unset or when no provider is configured, and the SMTP config ignores a database-only password.

## Administrator discount codes at signup

- Discount codes: a percentage (1–100), optionally limited to one application, with an optional redemption cap and expiry. Codes are stored uppercase and are never deleted.
- Signup accepts an optional `discountCode`. A code must be active, unexpired, under its cap, and (when scoped) used with that application's signup. Anything else returns `400 "That discount code isn't valid."`, with no account details revealed.
- A redemption is recorded in the same transaction as the new account. The cap is enforced in one conditional `UPDATE`, so two signups can't both take the last slot.
- Admin: `GET`/`POST /api/v1/admin/discount-codes`, and `PATCH /api/v1/admin/discount-codes/:id` with `{ active }`. Every create and switch is audited.
- Schema: `discount_codes` and `discount_redemptions`, added by the additive migration `20261220190000_discount_codes`. The `User` and `Application` models gain back-relations.
- Not in this change: applying the discount at checkout (Stripe coupons). The redemption and percentage are stored, but charges don't use them yet.
- Tests: normalization, validity rules, expiry, deactivation, application scoping, the redemption cap, and audit records.

## Administrator feature flags and site banners

- Feature flags: named on/off switches. `GET /api/v1/admin/flags` lists them; `PUT /api/v1/admin/flags/:key` with `{ enabled, description? }` creates or updates one. Keys are lowercase, 2–63 characters.
- Site banners: three slots, one per audience. `GET /api/v1/admin/banners` lists them; `PUT /api/v1/admin/banners/:audience` (ALL, AUTHENTICATED or ANONYMOUS) with `{ enabled, message }` sets one. Messages are at most 500 characters, and an enabled banner needs a message.
- Public read: `GET /api/v1/site` returns the enabled flags and the banners that apply to the caller. ALL shows to everyone, AUTHENTICATED only to signed-in users, ANONYMOUS only to signed-out visitors. It exposes no other data.
- Every change is audited (`feature_flag.update`, `site_banner.update`).
- Schema: `feature_flags`, `site_banners` and the `SiteBannerAudience` enum, added by the additive migration `20261220180000_feature_flags_and_banners`.
- Not in this change: rendering the banner in the UI, and a flag-evaluation helper in the app code.
- Tests: flag toggle and public visibility, key validation, banner audience rules, disabled and empty banners, message limits.

## Administrator platform stats and application switch

- New `GET /api/v1/admin/stats` (administrators only): user and admin counts, applications and how many are disabled, active subscriptions, 30-day request and error counts, audit events in the last 24 hours, and the 10 most recent audit entries.
- New `GET /api/v1/admin/applications` lists every application across owners, with the owner's email and switch state. Filter with `?disabled=true|false`.
- New `PATCH /api/v1/admin/applications/:uuid` with `{ disabled, reason? }` switches any application off or on. Disabling stops its linked services (token validation returns `403 APPLICATION_DISABLED`) and its checkout. Re-enabling clears the reason.
- Every switch writes an audit record (`application.disable` or `application.enable`) with the administrator as actor. Repeats are audited too.
- Schema: `applications.disabledAt` and `applications.disabledReason`, added by the additive migration `20261220170000_application_disable`.
- Not in this change: the admin dashboard UI, disabling a hosted storefront page (checkout is refused, but the page still renders), and the platform logs view beyond recent audit entries.
- Tests: platform counts, disable and re-enable with audit records, the quota refusal while disabled, and unknown-application handling.

## Platform Stripe keys live only in Secrets Manager

- Fixed: the admin settings page saved the Stripe secret and webhook keys to the database, but the Connect code and legacy billing read different places. All platform Stripe secrets are now read and written only through Secrets Manager.
- Secret names: `daywalker/stripe/secret-key` (shared with Connect) and `daywalker/stripe/platform-webhook-secret` (legacy webhook).
- The database keeps only masked display text. Saving a key removes any older database copy.
- Legacy checkout, the legacy webhook and the admin test-connection read from Secrets Manager and fail closed if a secret is missing.
- Deploy notes: the app's IAM role needs `secretsmanager:CreateSecret` and `secretsmanager:PutSecretValue` on the `daywalker/stripe/*` secrets. After deploying, re-save the platform Stripe keys in Admin → Settings, because existing database copies aren't migrated automatically.

## Application quota enforcement: service link and usage attribution

- Services can be linked to an application (`Service.applicationId`, nullable). Only administrators can link or unlink, through `PUT /api/v1/applications/:id/service`. Services have no owner in this codebase, so creators can't link their own yet.
- Token validation enforces the subscriber's plan for linked services only. The chain is: token → service → application → subscription (the token's owner) → plan. Services without an application are untouched, so existing consumers keep working.
- Denials return `403 NO_SUBSCRIPTION` when there's no active subscription, and `429 QUOTA_EXCEEDED` when the monthly or hourly request limit is reached. Denied requests are logged with their error code and never count toward usage.
- Usage counts only successful validations on the application's services for the subscriber's tokens. The month is UTC; the hour is a rolling window.
- Optional attribution: usage logs record the signing key the caller proved with, when the request was signed (`TokenUsageLog.callerKeyId`). It never gates access.
- Not enforced yet: the monthly unique-users limit, which isn't defined per subscriber. Counts come from the usage log, so they're approximate under bursts. Moving them to Valkey counters is a follow-up.
- Migration `20261220160000_service_quota_enforcement` is additive.
- Tests: plan limits, pending and missing subscriptions, rolling hour, subscriber scoping, and an endpoint-level check.

## Hosted storefront: sign-in access, logo rendering and styles

- Fixed: the proxy redirected signed-out visitors on `/store/:uuid` to `/login`, so the sign-in form could never appear. `/store` is now public.
- Fixed: `GET /api/v1/apps/:uuid/storefront` returned 401 without a session, which broke embeds. Only that exact GET path is public. Checkout and the other app routes still require a session.
- Fixed: the hosted page passed a render function into a client component, which React rejects. Hosted logos now use `next/image` through a client component, selected by an `optimizeLogo` flag. Embeds still get a plain `<img>`.
- Fixed: the hosted page used the configured site URL for checkout requests. It now uses same-origin paths, so the session cookie is sent.
- Added default storefront styles (`storefront.css`), scoped to the storefront and using the creator's brand colors.
- Test: proxy public-path regression tests.
- Browser-checked locally: signed-out sign-in form, sign-in with the session cookie set, and checkout reaching the route with the cookie.

## Buyer sign-in on hosted storefronts

- Hosted storefront pages (`/store/:uuid`) show a sign-in form to signed-out buyers. It uses the existing login route, including the authenticator-app second factor.
- The session is the httpOnly cookie set by login, so the token never reaches page JavaScript. Checkout on the same origin sends that cookie; the cookie is `SameSite=lax`, which blocks cross-site POSTs.
- Signed-in buyers see the plan buttons unchanged. Embedded storefronts keep using the creator-supplied bearer token.
- Each checkout click sends an `Idempotency-Key`, reused if the request is retried without a server response, so a double-click can't open two Checkout sessions.
- Not in this change: SMS second factor on the hosted page (use `/login`), and styling for the sign-in form.

## Idempotency-Key support

- Create endpoints accept an `Idempotency-Key` header: `POST /api/v1/applications`, `.../api-keys`, `.../credentials`, `.../plans`, `/api/v1/apps/:uuid/checkout`, and `/api/v1/connect/onboarding`.
- Keys are scoped to the caller (hash of the Authorization header, or IP when absent) and to the key itself. A retry with the same body replays the stored response with `Idempotent-Replayed: true`. Reusing a key with a different body returns 422. A retry while the first request is still running returns 409.
- Keys are released when the handler returns 5xx or throws, so the client can retry. Stored records expire after 24 hours.
- Stripe calls are idempotent too: Connect account creation uses a per-user key, and the caller's key is forwarded to Checkout session creation.
- Migration `20261220150000_idempotency_keys` is additive.
- Tests: replay, 422 on conflicting body, separate creates without a key, concurrent same-key requests run once, and retry after a 5xx.

## Signup transaction fix

- Closes the Phase 3 known gap. A link signup's user and subscription are now created in one database transaction, so either both exist or neither does.
- `dataStore.createUser` accepts an `inTransaction` step. That path never falls back to the in-memory store, so a database failure can't leave a user without its subscription.
- `subscribeNewUser` takes the transaction client.
- Test: a failing subscription step leaves no user behind.

## Phase 5, slice 2: secure logo uploads to S3

- Logos are uploaded straight from the browser to a private S3 bucket through a presigned PUT that expires after 5 minutes. The URL is bound to one object key, one content type, and an exact size.
- Before a logo is accepted, the server checks the stored object: it must sit under the application's own key prefix, be 2 MB or less, have an allowed type (PNG, JPEG or WebP), and start with that type's magic bytes. A file that only claims to be an image is rejected.
- `POST /api/v1/applications/:id/branding/logo` returns the presigned URL. `POST .../branding/logo/confirm` verifies the upload and sets it as the logo.
- Branding updates refuse any logo URL that wasn't uploaded for that application. A color-only change no longer clears an existing logo.
- Configuration: `S3_LOGO_BUCKET`, `AWS_REGION` and `S3_PUBLIC_BASE_URL` are non-secret settings. Credentials come from the host's IAM role. Deploy steps: keep the bucket private with public access blocked, serve logos through a CDN or public base URL, and add a CORS rule that allows PUT from the app's origin.
- Tests use a fake S3 client. The live bucket, IAM policy and CORS rule need verifying in staging.
- Next.js image optimization: `next.config.ts` allows the S3 hosts (`*.s3.amazonaws.com` and the configured region) and the CDN base as remote image sources, and sets responsive device and image sizes. Hosted storefront logos render through `next/image` (AVIF/WebP, lazy loading, sizes). Embeds on other sites keep a plain `<img>`, since `next/image` only runs inside Next.js.

## Phase 5, slice 1: storefronts and branding

- `AppBranding` model (display name, colors, https logo URL). Migration is additive.
- Branding is validated: colors must be 6-digit hex, and logos must be https URLs. Nothing that could inject script or CSS is accepted.
- `GET /api/v1/apps/:uuid/storefront` is public and read-only, with CORS, for embedding. It returns only active plans, branding, and public application fields. Owner and credential data are never included.
- `PUT /api/v1/applications/:id/branding` is owner or admin only.
- React storefront components (`src/components/storefront`): plan cards, monthly/annual toggle with savings shown, trial notice, and a checkout button. Colors are CSS custom properties, so creators can override styles.
- Client state uses Zustand, persisted to sessionStorage. It holds only the billing interval and selected plan.
- Hosted page at `/store/:uuid`. Plans stream in behind Suspense.
- Known gap: hosted pages have no buyer sign-in yet, so subscribing from a hosted page shows "Sign in to subscribe".
- Known gap: logo upload is not built. Creators host their own https logo for now.

## Phase 4, slice 2: Stripe Connect onboarding, webhooks and checkout

- Secrets go through a single interface (`src/lib/secrets`). Production reads from AWS Secrets Manager, through `AwsSecretsProvider`, cached for five minutes so rotation takes effect within that window. Startup wiring is in `instrumentation.ts`, and `AWS_REGION` is the only required non-secret setting. Nothing reads secrets from environment variables.
- Secret names are defined in one place (`SECRET_NAMES`), so IAM policies and rotation stay auditable.
- `POST /api/v1/connect/onboarding` creates the creator's Express connected account once and returns an onboarding link.
- `POST /api/v1/webhooks/stripe-connect` verifies the Stripe signature on the raw body. Each event is claimed once in `processed_webhook_events`, so retries never apply twice. It handles `checkout.session.completed` and `customer.subscription.updated` / `deleted`.
- `POST /api/v1/apps/:uuid/checkout` starts a subscription for the signed-in buyer on the creator's connected account, with the platform fee from `config/fees.ts`. Creators who have not finished onboarding get 409.
- Schema: `User.stripeConnectAccountId` and `AppSubscription.stripeSubscriptionId`, both nullable. Migration is additive.
- Payouts are handled by Stripe Connect automatically, so no payout code was needed.
- Not covered by automated tests: the live AWS Secrets Manager call. Verify it in staging with the real IAM role before launch.

## Phase 4, slice 1: platform fees and Stripe Connect checkout (PR #22)

- Added `src/config/fees.ts`, the single place platform fees are set (percent plus fixed cents).
- Added `buildSubscriptionCheckout()`: a pure builder for subscription Checkout sessions on the creator's connected account, using the configured application fee, annual pricing, and card-up-front trials.
- No schema changes and no network calls. Connect onboarding, webhooks, and payouts follow once Stripe keys are available.

## Phase 3: application signup links (PR #21)

- Added the `AppSubscription` model (one per user and application). Migration is additive.
- `POST /api/v1/auth/signup` accepts `applicationUuid`. Unknown, revoked, and planless applications return one generic error.
- Free default plans subscribe new accounts as `ACTIVE`; paid plans as `PENDING_PAYMENT` until billing confirms payment.
- Existing accounts never receive a subscription from a link.
- Known gap: user and subscription creation are not in one transaction yet.

## Phase 2: per-application plans, quotas and annual pricing (PR #21)

- Added the `AppPlan` model: monthly and annual prices in cents, trial days, monthly requests, requests per hour, monthly unique users (null means unlimited), and features.
- Pricing rules: free plans cannot carry an annual price or trial; annual cannot exceed twelve months at the monthly rate. Annual savings are shown only when they are a real discount.
- One default plan per application, enforced in a transaction. Archiving a plan clears its default flag.
- Added the pure `evaluateQuota()` helper. Enforcement in token validation comes in a later phase.

## Phase 1: applications, API keys and application-linked credentials (PR #19)

- Added the `Application` model (UUID v7 public id) and the `ApiKey` model. Keys store only a SHA-256 hash and a display prefix; the full key is shown once.
- `ClientCredential` gained a nullable `applicationId`. Legacy credentials are unchanged.
- Routes under `/api/v1/applications`: owner or admin only; others receive 404.

## Phase 0: consumer contract freeze (PR #19)

- Added golden tests pinning the validate error envelope, the JWKS shape, and the HKDF license key derivation.
- No runtime behavior changed.
