# license-api

Multi-tenant license service for software vendors. Each vendor (an account) has products, customers, and
licenses. One license is the source of truth for a product's web backend and its installed desktop app.

- `apps/license-api`: the Fastify service (Postgres, Drizzle).
- `packages/license-tokens`: token types and `verify()`. Public keys only: no private key, no secret key, no network.
- `packages/server-sdk`: the vendor's backend. Uses the secret key.
- `packages/desktop-sdk`: the installed app. Uses the publishable key for activation and a refresh token after that.

The entitlement payload is readable, by design. The private signing key, secret keys, and refresh tokens are the secrets.

## Run it

```bash
docker compose -f apps/license-api/docker-compose.yml up -d
export DATABASE_URL=postgresql://postgres:postgrespassword@localhost:5432/license_api
export LICENSE_ISSUER=https://license.example.com
export WEBHOOK_ENCRYPTION_KEY=$(node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))")
export ENTITLEMENT_SIGNING_KEYS='[{"kid":"2026-12-a","status":"active","privateJwk":{...}}]'
npm run db:migrate -w @daywalker/license-api
npm run start -w @daywalker/license-api
```

Generate the signing key once and keep it in a secret store:

```bash
node -e "const {generateKeyPairSync}=require('crypto');const k=generateKeyPairSync('ed25519').privateKey.export({format:'jwk'});console.log(JSON.stringify([{kid:'2026-12-a',status:'active',privateJwk:k}]))"
```

Rotation: add a new entry with `status: "active"`, set the old one to `"verify-only"` until its tokens expire, then remove it.

## Walkthrough

Every command below is run from `apps/license-api`. Keys print once.

```bash
# 1. Create the account, a product that sells on both channels, and keys
npm run admin -- create-account "Acme"                      # -> acc_…
npm run admin -- create-product acc_… "Pro Editor" both     # -> prd_…
npm run admin -- create-key acc_… secret                    # -> sk_live_…  (server only)
npm run admin -- create-key acc_… publishable prd_…         # -> pk_live_…  (shipped in the app)

# 2. Push a license (from the vendor's billing webhook or a sync job)
curl -X PUT $API/v1/licenses -H "authorization: Bearer $SK" -H 'content-type: application/json' -d '{
  "product_id":"prd_…","external_customer_id":"user_123","external_subscription_id":"sub_123",
  "plan":"pro","features":["export","sso"],"seats":2,"status":"active",
  "current_period_end":"2027-02-01T00:00:00Z"}'

# 3. Check it from the server SDK (web)
#    new ServerLicense({ baseUrl, secretKey, productId, issuer }).check("user_123", "export")

# 4. Create a desktop key for that license, then activate from the desktop SDK
curl -X POST $API/v1/licenses/lic_…/keys -H "authorization: Bearer $SK"    # -> license_key, shown once
#    new DesktopLicense({...}).activate("XXXX-XXXX-XXXX-XXXX", "Shelby's MacBook")

# 5. Refresh (the desktop SDK does this on launch, under 25% lifetime, and before online calls)
curl -X POST $API/v1/licenses/refresh -H 'content-type: application/json' \
  -d '{"refresh_token":"rft_…","device_id":"dev_…","install_id":"…","app_version":"1.4.0"}'

# 6. Lose the network: the SDK keeps the current entitlement until its exp, then stops.

# 7. Replay a rotated refresh token: the family dies, the device is deactivated, and the reply is refresh_reused.

# 8. Revoke: epoch bumps, refresh tokens are killed, devices deactivated. The next refresh returns license_inactive.
curl -X POST $API/v1/licenses/lic_…/revoke -H "authorization: Bearer $SK"
```

## Tokens

Compact JWS, `alg: EdDSA`, `typ: ent+jwt`, `kid` from the signing keys. Any other alg is rejected.

```json
{
  "alg": "EdDSA", "typ": "ent+jwt", "kid": "2026-12-a"
}
```
```json
{
  "iss": "https://license.example.com",
  "aud": "prd_…",
  "sub": "cus_…",
  "lic": "lic_…",
  "plan": "pro",
  "features": ["export", "sso"],
  "epoch": 4,
  "iat": 1799582400,
  "nbf": 1799582400,
  "exp": 1799668800,
  "jti": "ent_…",
  "dev": "dev_…"
}
```

`dev` is present on desktop tokens only. `exp` is the product's web TTL (15 minutes by default) or desktop TTL (24 hours). Clock skew is 60 seconds.

Verify locally with `@daywalker/license-tokens`:

```ts
import { verify } from "@daywalker/license-tokens";
const result = await verify(token, { jwks, issuer, audience: productId, requireDevice: true });
```

## Errors

```json
{ "error": { "code": "seat_limit", "message": "all seats are in use", "seats_used": 2, "seats_allowed": 2, "devices": [{ "id": "dev_…", "label": "Office iMac", "last_seen_at": "…" }] } }
```

| Status | Codes |
| --- | --- |
| 401 | `unauthenticated`, `invalid_token`, `refresh_reused`, `invalid_license_key`, `epoch_stale`, `invalid_signature` |
| 402 | `license_inactive` |
| 403 | `feature_not_entitled`, `browser_origin_not_allowed` |
| 404 | `not_found` |
| 409 | `seat_limit`, `device_mismatch`, `replayed_event` |
| 429 | `rate_limited` |

Irrelevant fields are left out.

## Endpoints

Vendor (secret key, `Authorization: Bearer sk_live_…`):

| Route | Purpose |
| --- | --- |
| `PUT /v1/customers/:external_id` | Create or update a customer |
| `PUT /v1/licenses` | Upsert by (account, product, customer). Renewal leaves the epoch alone; canceled or revoked bumps it |
| `POST /v1/licenses/:id/keys` | Create a desktop license key (shown once) |
| `POST /v1/licenses/:id/revoke` | Revoke: epoch bump, refresh killed, devices deactivated |
| `POST /v1/licenses/:id/logout-everywhere` | Epoch bump and refresh killed; the subscription stays active |
| `POST /v1/devices/:id/deactivate` | Free one seat and kill that device's refresh |
| `POST /v1/entitlements/check` | Web check: `{product_id, external_customer_id, feature?}` |
| `POST /v1/entitlements/introspect` | `{entitlement}`: is this desktop or web token still good |
| `POST /v1/webhook-endpoints` | Create an outbound endpoint; the secret is returned once |

Desktop (publishable key for activate; the refresh token is the credential for refresh):

| Route | Purpose |
| --- | --- |
| `POST /v1/devices/activate` | `Authorization: Bearer pk_live_…`, `{license_key, install_id, label?, app_version?, platform?}` |
| `POST /v1/licenses/refresh` | `{refresh_token, device_id, install_id, app_version?}` |

Other:

| Route | Purpose |
| --- | --- |
| `POST /v1/webhooks/vendor` | Inbound vendor webhook: `x-webhook-endpoint`, `webhook-id`, `webhook-signature` |
| `GET /.well-known/jwks.json` | Public keys |

## Webhooks

Outbound events: `license.updated`, `license.revoked`, `device.activated`, `device.deactivated`, `refresh.reused`.

Every delivery is a POST with JSON `{id, type, created, data}` and these headers:

- `Webhook-Id`: the event id. Retries reuse it.
- `Webhook-Timestamp`: unix seconds.
- `Webhook-Signature`: `t=<timestamp>,v1=<hex>`. The HMAC-SHA256 of `<timestamp>.<raw body>`, keyed with the endpoint secret.

Verify with `verifyWebhookSignature(secret, rawBody, {timestamp, signature})` from `@daywalker/server-sdk`. It compares in constant time and refuses timestamps more than five minutes away.

Failures retry with backoff (30 s, 2 min, 10 min, 1 h, then every 6 h) for up to 20 attempts. Send due deliveries with `dispatchDue`; `server.ts` calls it every five seconds.

Inbound (`POST /v1/webhooks/vendor`): the account comes from the endpoint, not the body. The HMAC covers the raw body and the timestamp, and a timestamp more than five minutes away is refused. The body has the same shape as `PUT /v1/licenses`. A repeated `Webhook-Id` returns `{duplicate: true}` and changes nothing.

## Security notes

- Keys (`sk_`, `pk_`), license keys, refresh tokens, and webhook secrets are stored as SHA-256 hashes, except webhook secrets. Those are encrypted with `WEBHOOK_ENCRYPTION_KEY` (AES-256-GCM) because HMAC needs the raw value. Digests are compared in constant time.
- Publishable keys can only activate. A secret key of one account cannot touch another account's data. The vendor routes refuse publishable keys.
- Activation refuses requests with an `Origin` header. No CORS plugin is registered, so browsers can't use the API.
- Logs carry account, license, device, and error codes. Authorization and webhook signature headers are redacted, and request bodies are not logged.
- Private signing keys exist only in the `ENTITLEMENT_SIGNING_KEYS` environment of the API process.
- Rate limits: activate by IP and by license key; refresh by IP and by device. The counters are in memory, so each process counts on its own. Move them to Valkey before running more than one process.

## Limits and known gaps

- Rate-limit counters are per process (see above).
- The OS keychain is not in this repo. `desktop-sdk` defines the `Keychain` interface and ships `MemoryKeychain` for tests. Each app supplies its own OS implementation.
- Outbound webhooks are dispatched from the API process on a timer. Run one dispatcher, or move dispatch to a job.

## Tests

```bash
npm test -w @daywalker/license-api
```

Tests use Postgres. Set `TEST_DATABASE_URL` to point elsewhere; the default is `license_api_test` on localhost. They run one file at a time, because the files share the database.
