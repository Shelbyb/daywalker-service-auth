# Licensing

The license service runs inside the platform app. Its code is in `src/lib/license/`, its routes are
`src/app/api/v1/[...license]/route.ts` (served at `/api/v1/*`) and `src/app/api/v1/admin/licensing/*` (admin), and its admin screen is **Admin → Licenses**.

Shared packages (workspaces, used by the app and by vendors' code):

- `packages/license-tokens`: token types and `verify()` (public keys only).
- `packages/server-sdk`: the vendor's backend (secret key).
- `packages/desktop-sdk`: the installed app (publishable key, then refresh token).

## Setup

1. **Migrate.** `npm run db:deploy` applies `prisma/migrations/20261224120000_license_service_port`.
   It drops the old license tables (`licenses`, `license_devices`, `license_entitlements`,
   `client_bearer_tokens`) and creates the `license_*` tables. Nothing in the platform read them.
2. **Secrets** (AWS Secrets Manager, names from `SECRET_NAMES` in `src/lib/secrets/index.ts`):
   - `daywalker/license/signing-keys`: JSON array `[{ "kid", "status": "active" | "verify-only", "privateJwk" }]`.
     Generate an Ed25519 key with
     `node -e "const {generateKeyPairSync}=require('crypto');const k=generateKeyPairSync('ed25519').privateKey.export({format:'jwk'});console.log(JSON.stringify([{kid:'2026-12-a',status:'active',privateJwk:k}]))"`.
     Rotate by adding a new `active` entry and setting the old one to `verify-only` until its tokens expire.
   - `daywalker/license/webhook-encryption-key`: 32 random bytes, base64url.
     Generate with `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`.
   - `daywalker/license/key-pepper`: 32 random bytes, base64url. Keys API keys, license keys and refresh tokens with HMAC-SHA256,
     so a database leak alone can't be checked against guessed keys. Generate the same way. Changing it invalidates every existing key and refresh token (devices must activate again).
   The `daywalker/*` IAM grant already covers both.
3. **Issuer.** Entitlement `iss` is the platform's public URL (`NEXT_PUBLIC_APP_URL`).
4. **Webhook dispatch.** Outbound webhooks are sent every 5 seconds by a timer started in `src/instrumentation.ts`.
   Set `DISABLE_LICENSE_WEBHOOK_DISPATCH=true` to turn it off on instances that should not send.

## Setting up a product (admin screen)

1. **Licenses → Products and keys → New account**: the vendor, or your own business.
2. **Add product**: web, desktop, or both. Desktop products need a publishable key.
3. **New API key**: a *secret* key for the vendor's backend, a *publishable* key for the installed app.
   Each key is shown once.
4. **New license** creates a license by hand. Vendors normally send licenses through `PUT /api/v1/licenses` instead.
5. Open a license to see its devices, create activation keys, remove seats, sign out all devices, or revoke.

## Model

- A **license** is one customer's access to one product: `plan`, `features`, `seats`, `status`
  (`active | past_due | canceled | revoked`), `current_period_end`, and an `entitlementEpoch`.
- A **device** is a seat, activated with a license key. A **refresh token** belongs to a device.
- A license is usable when it is `active`, or `past_due` inside the product's grace period.
  `canceled` and `revoked` are never usable.
- **Expiry** is the product's TTL: 15 minutes for web entitlements, 24 hours for desktop. It is not an offline window.
  Refresh tokens last 30 days.
- **Seats** are enforced at activation. `plan` and `features` are advisory fields in the token.

## Tokens

Compact JWS, `alg: EdDSA`, `typ: ent+jwt`, `kid` from the signing keys. Any other alg is rejected.

```json
{
  "iss": "https://app.example.com", "aud": "prd_…", "sub": "cus_…", "lic": "lic_…",
  "plan": "pro", "features": ["export", "sso"], "epoch": 4,
  "iat": 1799582400, "nbf": 1799582400, "exp": 1799668800, "jti": "ent_…", "dev": "dev_…"
}
```

`dev` is present on desktop tokens only. Verify locally with `@daywalker/license-tokens`, using the public keys at
`/.well-known/jwks.json`.

## Endpoints

Vendor (secret key, `Authorization: Bearer sk_live_…`):

| Route | Purpose |
| --- | --- |
| `PUT /api/v1/customers/:externalId` | Create or update a customer |
| `PUT /api/v1/licenses` | Upsert by (account, product, customer). Renewal leaves the epoch alone; canceled or revoked bumps it |
| `POST /api/v1/licenses/:id/keys` | Create a desktop license key (shown once) |
| `POST /api/v1/licenses/:id/revocations` | Revoke: epoch bump, refresh killed, devices deactivated |
| `DELETE /api/v1/licenses/:id/sessions` | Epoch bump and refresh killed; the subscription stays active |
| `PATCH /api/v1/devices/:id` with `{"status": "deactivated"}` | Free one seat and kill that device's refresh |
| `POST /api/v1/entitlement-checks` | Web check: `{product_id, external_customer_id, feature?}` |
| `POST /api/v1/token-introspections` | `{entitlement}`: is this desktop or web token still good |
| `POST /api/v1/webhook-endpoints` | Create an outbound endpoint; the secret is returned once |
| `POST /api/v1/vendor-webhook-events` | Inbound vendor webhook: `x-webhook-endpoint`, `webhook-id`, `webhook-signature` |

Desktop (publishable key to activate; the refresh token to refresh):

| Route | Purpose |
| --- | --- |
| `POST /api/v1/devices` | `Authorization: Bearer pk_live_…`, `{license_key, install_id, label?, app_version?, platform?}` |

Writes that create or upsert accept an `Idempotency-Key` header (up to 255 characters). A retry with the same key and body replays the first response. The same key with a different body gets 422. A response that returns a secret (a license key, a webhook signing secret, a device's refresh token) is never stored, so a retry gets 409 and the secret is not recoverable from the database.
| `POST /api/v1/refresh-tokens` | `{refresh_token, device_id, install_id, app_version?}` |

Other: `GET /api/v1/health`, `GET /api/v1/jwks` (also `/.well-known/jwks.json`).

## Errors

| Status | Codes |
| --- | --- |
| 400 | `bad_request` |
| 401 | `unauthenticated`, `invalid_token`, `refresh_reused`, `invalid_license_key`, `epoch_stale`, `invalid_signature` |
| 402 | `license_inactive` |
| 403 | `feature_not_entitled`, `browser_origin_not_allowed` |
| 404 | `not_found` |
| 409 | `seat_limit`, `device_mismatch`, `replayed_event` |
| 429 | `rate_limited` |

Rate limits are counted in Valkey, so the limit holds across every instance. If Valkey is unavailable, each instance
counts in memory for itself, so the effective limit can be higher than stated during an outage. Activation keys are
hashed before they reach Valkey.

## Admin API

All under `/api/v1/admin` and checked with `requireAdmin(…, "licenses:manage")`. Mutations write a platform audit entry.

| Route | Purpose |
| --- | --- |
| `GET/POST /admin/licensing/accounts` | List accounts with their products; create one |
| `POST /admin/licensing/accounts/:accountId/products` | Add a product to an account |
| `POST /admin/licensing/accounts/:accountId/api-keys` | Create a secret or publishable key (returned once) |
| `GET/POST /admin/licensing/accounts/:accountId/webhook-endpoints` | List or create an outbound webhook endpoint |
| `GET /admin/licensing/accounts/:accountId/{deliveries,inbound-events,audit-events}` | Paged activity, newest first |
| `GET/POST /admin/licensing/licenses` | List (`status`, `accountId`, `q`); create or update by hand |
| `GET /admin/licensing/licenses/:id` | Detail with devices and active activation keys |
| `PUT /admin/licensing/licenses/:id/customer` | Set the customer's email (empty clears it) |
| `POST /admin/licensing/licenses/:id/access-checks` | Run the vendor's entitlement check for this license |
| `POST /admin/licensing/licenses/:id/revocations` | Revoke the license |
| `DELETE /admin/licensing/licenses/:id/sessions` | End every session on the license |
| `POST /admin/licensing/licenses/:id/keys` | New activation key (returned once) |
| `PATCH /admin/licensing/licenses/:id/devices/:deviceId` | Set `status` to `deactivated` to free one seat |
| `POST /admin/licensing/token-introspections` | Check a token for an account |
