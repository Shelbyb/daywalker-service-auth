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
6. **Encryption.** The signed token is wrapped in a JWE (`dir` with A256GCM), using `LICENSE_PAYLOAD_KEY` (32 random bytes, base64url, in Secrets Manager). The wrapper hides the buyer's features and identifiers from people who read the token. It is not secret from the SDK, which must hold the key to read the license, so a determined developer can still decrypt it. A token that isn't encrypted is refused.
7. **Offline window.** A token's `exp` is never later than `LICENSE_MAX_OFFLINE_DAYS` (default 30) after it is issued, even when the entitlements run longer. A device that stays offline past that stops accepting the token until it refreshes online.

## Daily check

- The SDK checks the license **once a day**, at any time, against `POST /api/v1/licenses/refresh`. The time of day doesn't matter.
- If the check succeeds, the server returns a fresh token. If the subscription is paid, its expiry moves to the end of the next billing period.
- If the device is offline, the SDK keeps using its current token until its `exp`, which is at most the offline window away. It does not need to reach us during that time.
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
apps  [ { id: app UUID, name, exp, features: ["<app UUID>:<key>", ...] } ]
```

### Example: decoded payload

A license for a bundle of two applications. The first has the premium AI feature.

```json
{
  "iss": "https://auth.daywalker.dev",
  "aud": "daywalker-license",
  "sub": "5c2b7e10-3f8a-4d2e-9b6c-1a0e4f7d9c31",
  "jti": "a9d41f62-0c3e-4b8a-8e57-2f6d1b9c0e44",
  "iat": 1799913600,
  "nbf": 1799913600,
  "exp": 1802505600,
  "lic": {
    "type": "paid",
    "buyer": "e1f3c9a7-6b2d-4a58-9c0f-7d4e2b8a1f63"
  },
  "apps": [
    {
      "id": "0190f3a2-7c1e-7d4b-9a2f-6e1c8b3d5a10",
      "name": "AI Studio",
      "exp": 1802505600,
      "features": [
        "0190f3a2-7c1e-7d4b-9a2f-6e1c8b3d5a10:appname:premium:ai",
        "0190f3a2-7c1e-7d4b-9a2f-6e1c8b3d5a10:appname:export:pdf"
      ]
    },
    {
      "id": "0190f4b1-2d3e-7a6c-8b1d-9e0f2a4c6b87",
      "name": "Team Reports",
      "exp": 1804089600,
      "features": []
    }
  ]
}
```

The header is `{"alg":"EdDSA","kid":"2026-12-a","typ":"JWT"}`. The signature is the third segment. Here `exp` is 1802505600 (the earliest entitlement, AI Studio), so the whole license stops working at that time, even though Team Reports runs longer.

A free or trial license has the same shape, with `lic.type` set to `free` or `trial`, and with empty `features` lists where the creator has not defined any.

Free and trial licenses use the same format, with a short `exp` and `type` set to `trial`. Trials don't renew without a paid plan.

## Limits are optional

Plan limits (max devices, monthly unique users, requests) are suggestions shown with the tier, like features. They are **not enforced by default**. A creator can set a value, and the platform can turn enforcement on later for a plan.

The only required part of a license is its **expiration**. Free tiers may leave every other field empty. A free tier has no payment, so its expiry is the only thing that ends it.

## Features and their identifiers

Each application has a **feature catalogue**. Each entry has two parts:

| Field | Who sees it | Example |
| --- | --- | --- |
| Display text (name and description) | Buyers, on the product page | "Premium AI Assistant": "Unlimited drafts, priority models, and team sharing." |
| Identifier (`key`) | The application, in the license | `appname:premium:ai` |

The identifier is what the application checks. It is written by the creator and must be stable, because licenses carry it. Rules:

- 1 to 80 characters: lowercase letters, digits, `-` and `_`, with `:` separating segments.
- Up to 4 segments. Each segment starts with a letter or digit.
- Unique within the application.
- Never shown to buyers. Display text can change at any time; the identifier shouldn't.

In a license, the identifier is prefixed with the application's UUID so that two applications can't collide:

```
<application UUID>:<key>        e.g.  0190f3a2-7c1e-7d4b-9a2f-6e1c8b3d5a10:appname:premium:ai
```

The license token does not encrypt this data. It is signed, which means anyone can read it and nobody can change it. Feature names are not secret, so this is fine. Do not put secrets in a license.

## Devices

- A device is a stable identifier the SDK or client sends (hashed). Hosted pages use a per-buyer-session identifier. Plain API callers send their own.
- A plan may set a **max devices** value. It is advisory unless enforcement is on for that plan.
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
- Whether enforcement of limits is per plan, per application, or both.
- Whether the signed payload should also be encrypted (JWE). Today it is readable and signed.


## Endpoints

All license endpoints take `Authorization: Bearer dwb_...`, from `POST /api/v1/licenses/token` with the application's client credentials (scope `licenses:validate`). The bearer identifies the application.

| Method and path | Purpose |
| --- | --- |
| `POST /api/v1/licenses/token` | Exchange client credentials for a 15-minute bearer token |
| `POST /api/v1/licenses/validate` | `{token, feature?}`: is the license valid, and for this application, its expiry and whether `feature` is granted |
| `POST /api/v1/licenses/refresh` | `{token}`: the daily check. Returns a fresh token |
| `POST /api/v1/licenses/devices` | `{token, deviceId}`: activate a device. 409 `device_limit_reached` at an enforced limit |
| `DELETE /api/v1/licenses/devices/:deviceId` | `{token}`: remove a device |
| `GET /.well-known/license-keys.json` | Public keys (no bearer needed) |

Every response for a license includes `limits`, for example `{"devices": {"max": 3, "current": 1, "enforced": false}}`.

## Configuration

- `LICENSE_SIGNING_KEYS`: JSON signing keys, one active.
- `LICENSE_PAYLOAD_KEY`: base64url, 32 bytes, for the JWE wrapper.
- `LICENSE_MAX_OFFLINE_DAYS`: offline window, default 30.
