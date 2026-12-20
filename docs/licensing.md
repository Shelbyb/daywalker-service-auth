# Licensing: design

Status: design, agreed in conversation. Build order at the end.

## What a license is

A license is a signed token (JWT, EdDSA on Ed25519) that says which applications a buyer can use, until when, and with which features. It is issued when a checkout completes, renewed while a subscription is paid, and checked by the SDK, the hosted page, or a plain API call.

One license can cover several applications (a bundle). Each application in it has its own expiry and feature list.

## How the signing process works

1. **Keys.** The platform holds Ed25519 signing keys. Each has a key ID (`kid`). One key is *active* and signs new tokens. Older keys stay *verify-only* until every token they signed has expired, so rotation never breaks a valid license.
2. **Private keys** live in Secrets Manager (`daywalker/license/signing`), never in the database or the repo. The app reads them at start-up.
3. **Public keys** are published at `/.well-known/license-keys.json` (JWKS). The SDK fetches them and caches them, so it can check a token offline.
4. **Issuing.** On checkout, or on renewal, the server builds the claims, signs them with the active key, and returns the token.
5. **Checking.** Anyone with the public key can verify the signature and the expiry, with no network call.

## Daily check

- The SDK checks the license **once a day**, at any time, against `POST /api/v1/licenses/refresh`. The time of day doesn't matter.
- If the check succeeds, the server returns a fresh token. If the subscription is paid, its expiry moves to the end of the next billing period.
- If the device is offline, the SDK keeps using its current token until its `exp`. It does not need to reach us.
- Each token's `exp` is the **earliest** expiry of its applications. Once that passes, it stops working offline.

Trade-off: a refund or chargeback reaches an offline device only when the token expires or the device next checks online. The maximum exposure is the time left on the token. For annual plans that can be up to a year. A cap such as `LICENSE_MAX_OFFLINE_DAYS` can limit it; that is an open decision.

## Claims

```
iss   "https://auth.daywalker.dev"
aud   "daywalker-license"
sub   license UUID
jti   token ID (unique per issue)
iat   issued at
nbf   not before (= iat)
exp   earliest application expiry in the license
kid   header: signing key ID
lic   { type: "paid" | "trial" | "free", buyer: account UUID }
apps  [ { id: app UUID, name, exp, features: ["..."] } ]
```

Free and trial licenses use the same format, with a short `exp` and `type` set to `trial`. Trials don't renew without a paid plan.

## Devices

- A device is a stable identifier the SDK or client sends (hashed). Hosted pages use a per-buyer-session identifier. Plain API callers send their own.
- Each plan has a **max devices** value, set by the creator when they set up a paid tier. Null means unlimited.
- Activation adds a device to the license. Refresh and validate count only devices already active.
- When the limit is reached, the API refuses the new device:

```json
{
  "error": "device_limit_reached",
  "message": "This license is already active on the maximum number of devices.",
  "limit": 3,
  "activeDevices": 3,
  "actions": [
    { "type": "renew", "label": "Upgrade or renew", "url": "https://.../account/licenses/<id>" },
    { "type": "remove_device", "label": "Remove a device", "url": "https://.../account/licenses/<id>/devices" }
  ]
}
```

The client picks the action it can show. A hosted page links straight to the buyer account. An SDK or plain-API integration shows the URLs as text, or hands them to the host app.

## Endpoints

| Method and path | Purpose |
| --- | --- |
| `POST /api/v1/licenses/validate` | Checks a token (or license key) against a device and an application. Returns the entitlement for that application. |
| `POST /api/v1/licenses/refresh` | Daily check. Returns a fresh token if the license is still valid. |
| `POST /api/v1/licenses/devices` | Activates a device, counted against the plan's max devices. |
| `DELETE /api/v1/licenses/devices/:deviceId` | Removes a device, freeing a slot. |
| `GET /.well-known/license-keys.json` | Public keys (JWKS). |

## Data model (planned)

- `License`: id, uuid, buyer account, type, status, created, revokedAt.
- `LicenseEntitlement`: license, application, expiresAt, features.
- `LicenseDevice`: license, deviceHash, firstSeenAt, lastSeenAt, revokedAt.

Migrations stay additive.

## Build order

1. Token module: sign, verify, rotate, JWKS. Tests. (this change)
2. Data model and migrations.
3. Issue on checkout completion and on renewal.
4. Validate, refresh, and device endpoints, with the error format above.
5. Trials.
6. Buyer account: list and copy or download licenses, remove devices, password, MFA, passkeys.
7. Product showcase pages for creators.

## Open decisions

- Revocation cap for offline use (see Daily check).
- Whether a free plan needs a device limit.
