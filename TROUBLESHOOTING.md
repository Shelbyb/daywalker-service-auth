# Daywalker Service Validation & SDK Troubleshooting Guide

This guide covers common issues, error codes, failure modes, and diagnostic workflows when integrating with the **Daywalker API** (`POST /api/v1/tokens/validate`) or using the **`@shelbyb/daywalker-sdk`** (or `@daywalker-sdk`) npm package.

> **The authoritative error list is the [Error code reference](https://auth.daywalker.dev/docs/error-codes) at `/docs/error-codes`** (source: `src/lib/docs/guides/error-codes.ts`). It is generated alongside the handlers and covers every code, including the signing-key, config-bundle and admin endpoints that this guide doesn't. Where the two disagree, the reference wins.

---

## Table of Contents

1. [Quick Diagnostic Flowchart](#1-quick-diagnostic-flowchart)
2. [Common HTTP Status Codes & Error Messages](#2-common-http-status-codes--error-messages)
   - [400 Bad Request](#400-bad-request)
   - [401 Unauthorized](#401-unauthorized)
   - [403 Forbidden](#403-forbidden)
   - [429 Too Many Requests](#429-too-many-requests)
   - [500 / 503 Server & Infrastructure Errors](#500--503-server--infrastructure-errors)
3. [RFC 9421 HTTP Message Signatures & Key Registration](#3-rfc-9421-http-message-signatures--key-registration)
4. [Caller Allowlists: IPs, CIDR, Domains & DNS](#4-caller-allowlists-ips-cidr-domains--dns)
5. [Service Lifecycle Stages (DRAFT & TESTING)](#5-service-lifecycle-stages-draft--testing)
6. [Rate Limiting (Sliding Window Mechanics)](#6-rate-limiting-sliding-window-mechanics)
7. [`@shelbyb/daywalker-sdk` Troubleshooting](#7-shelbybdaywalker-sdk-troubleshooting)
   - [Environment Variables Checklist](#environment-variables-checklist)
   - [CLI Setup (`init` & `check`) Issues](#cli-setup-init--check-issues)
   - [Next.js, Serverless & Container Pitfalls](#nextjs-serverless--container-pitfalls)
   - [Browser vs. Server-Side Validation](#browser-vs-server-side-validation)
8. [Client Credentials, Access Tokens & Refresh](#8-client-credentials-access-tokens--refresh)
9. [Diagnostic Tools & Testing Recipes](#9-diagnostic-tools--testing-recipes)

---

## 1. Quick Diagnostic Flowchart

```text
[Incoming Validation Request]
           │
           ▼
1. Is JSON payload valid with `token`? (no service slug is sent)
   ├── NO  ─► 400 INVALID_REQUEST ("'token' is required...")
   └── YES
           ▼
2. Is token format valid (`srv_live_<entropy>`, ≥40 chars)?
   ├── NO  ─► 401 INVALID_TOKEN ("Invalid token format")
   └── YES
           ▼
3. Does token SHA-256 hash exist in database?
   ├── NO  ─► 401 INVALID_TOKEN ("Invalid or nonexistent API token")
   └── YES
           ▼
4. Is token ACTIVE and not expired?
   ├── NO  ─► 401 REVOKED / EXPIRED / INVALID_TOKEN ("Token has been revoked" / "API token has expired")
   └── YES
           ▼
5. Caller credentials sent (access token or signature)?
   ├── Expired access token ──► 401 ACCESS_TOKEN_EXPIRED (refresh it)
   ├── Bad access token / revoked API or signing key ──► 401 INVALID_ACCESS_TOKEN / INVALID_API_KEY
   ├── Invalid Signature ──► 401 / 400 (STALE, REPLAY, DIGEST_MISMATCH, etc.)
   └── OK / none (Pass)
           ▼
5b. Has the proven domain been revoked platform-wide?
   ├── YES ─► 403 DOMAIN_REVOKED ("Domain '<domain>' has been revoked")
   └── NO (Pass)
           ▼
6. Does token have an Allowlist?
   ├── YES ─► Domain proven by the access token / signature, or Connecting IP / DNS Proof
   │          └── Host/IP Mismatch  ──► 403 DOMAIN_MISMATCH ("Signed domain not on allowlist...")
   └── NO (Pass)
           ▼
6b. Do the token and the caller's grant share a service?
   ├── NO  ─► 403 SERVICE_NOT_GRANTED
   └── YES (first shared service is served)
           ▼
7. Service Stage & Lifecycle checks:
   ├── REVOKED   ─► 403 SERVICE_REVOKED
   ├── SUSPENDED ─► 403 SERVICE_SUSPENDED
   ├── DRAFT     ─► 403 Forbidden ("Service is in draft and cannot be used")
   ├── TESTING   ─► Token owner is ADMIN? (YES ─► Pass; NO ─► 403 Forbidden)
   ├── Additional service, owner no longer entitled ─► 403 INVALID_TOKEN
   ├── INACTIVE/ARCHIVED ─► 403 Forbidden ("Service is currently inactive")
   └── ACTIVE (Pass)
           ▼
8. Sliding-Window Rate Limits (Minute + Hourly):
   ├── Limit Exceeded ─► 429 RATE_LIMITED (Includes `Retry-After` header)
   └── Under Limit    ─► 200 OK {"valid": true, ...}
```

---

## 2. Common HTTP Status Codes & Error Messages

### 400 Bad Request

| Error Code / Message | Root Cause | Solution |
|---|---|---|
| `INVALID_REQUEST`: *"'token' is required in request body"* | Request body is missing `token`, or body was not sent as `application/json`. | Ensure `Content-Type: application/json` is sent with a JSON body: `{"token": "srv_live_..."}`. No service slug is needed. |
| `DIGEST_MISMATCH`: *"Content-Digest header is required when the request has a body"* | The request has a body but no `Content-Digest` header. | Send `Content-Digest: sha-256=:<base64-sha256-hash>:` matching RFC 9530. |
| `DIGEST_MISMATCH`: *"Content-Digest does not match the request body"* | The body sent differs from the body used to compute the `Content-Digest` (e.g. middleware serialized JSON with extra spaces, or changed encoding). | Compute SHA-256 digest on the exact raw request bytes before sending. Ensure intermediate proxies do not mutate the body. |
| `invalid_request` (token, introspection, revocation endpoints) | The body was neither a JSON object nor form-encoded, `token` was missing, or `expires_in` wasn't a number. | Send JSON or `application/x-www-form-urlencoded`. |
| `invalid_dpop_proof` (token endpoint) | DPoP is mandatory on every grant and refresh; `code` is `DPOP_REQUIRED`, `INVALID_DPOP_PROOF` or `DPOP_REPLAY`. | See [DPoP errors](#dpop-errors). |

Every other signature failure is a **401**, not a 400 — see below.

### 401 Unauthorized

| Error Code / Message | Root Cause | Solution |
|---|---|---|
| `INVALID_TOKEN`: *"Invalid token format"* | The token string does not start with `srv_live_` or is shorter than 40 characters. | Check that the entire token string was copied. Do not pass placeholder text or truncated strings. |
| `INVALID_TOKEN`: *"Invalid or nonexistent API token"* | No token matching the SHA-256 digest exists in the database. | Verify that the token was issued in the active environment (e.g., local dev database vs. production). |
| `REVOKED`: *"Token has been revoked"* | The token status is `REVOKED`. | Issue a new API token from the Daywalker dashboard or re-enable the token. |
| `EXPIRED`: *"API token has expired"* | The token's `expiresAt` date is in the past. | Create a new token with an extended expiration or no expiration. |
| `MISSING_AUTHORIZATION`: *"Authorization: Bearer <API key> is required"* | Request has HTTP signature headers, but the `Authorization` header with the Bearer API key is absent. | Provide `Authorization: Bearer <DAYWALKER_API_KEY>` in the request headers. |
| `INVALID_API_KEY`: *"API key is invalid, revoked, or expired"* | The Bearer token in the `Authorization` header is invalid or inactive. | Update your `DAYWALKER_API_KEY` with a valid, active token. |
| `ACCESS_TOKEN_EXPIRED`: *"The access token has expired..."* | The Bearer access token's `exp` passed. | Call `POST /api/v1/oauth/token` with `grant_type=refresh_token` and retry. |
| `INVALID_ACCESS_TOKEN`: *"The access token is invalid"* | The Bearer value isn't an access token Daywalker issued (wrong signature, a refresh token, or garbage). | Use the `access_token` from the token endpoint, not the `refresh_token` or your API key. |
| `INVALID_API_KEY`: *"The client credentials behind this access token are no longer valid"* | The API key was revoked/expired or the signing key was removed since the access token was issued. | Fix the credentials, then get a new access token with `grant_type=client_credentials`. |
| `invalid_grant` (token endpoint) | The refresh token is invalid, expired, was already used (this revokes the whole session), or its API key/signing key is gone. | Sign in again with `grant_type=client_credentials`. Refresh one request at a time: parallel refreshes look like a replay. |
| `invalid_client` (token endpoint) | The `client_credentials` request is missing or has an invalid RFC 9421 signature or API key; `code` says which. | Sign the request as in [section 3](#3-rfc-9421-http-message-signatures--key-registration). |
| `STALE_SIGNATURE`: *"created must be within 300 seconds of the server clock"* | The client machine's clock has drifted more than 5 minutes (±300s) from UTC, or `created` was formatted in milliseconds instead of seconds. | Synchronize system clock via NTP (`ntpdate`, `timedatectl`). Ensure `created` is Unix seconds (`Math.floor(Date.now() / 1000)`). |
| `REPLAY_DETECTED`: *"Replay detected: this signature was already used"* | A signature was reused within the 5-minute replay cache window. | Each HTTP request must be signed freshly with a unique signature and timestamp. Never cache signed headers across multiple requests. |
| `UNKNOWN_KEY`: *"No active key '<keyId>' is registered for this service"* | The `keyid` specified in `Signature-Input` has not been registered or was revoked. | Register the Ed25519 public key using `npx daywalker init` or `POST /api/v1/keys/register`. |
| `INVALID_SIGNATURE`: *"Signature verification failed"* | Cryptographic Ed25519 signature did not verify against the registered public key. | Check that `DAYWALKER_SIGNING_KEY` corresponds to the registered public key, and that the signature base matches the exact method, path, and authority of the request. |
| `MISSING_SIGNATURE`: *"Both Signature-Input and Signature headers are required"* | Only one of the two headers was sent, or the token endpoint received no signature at all. | Send both headers. |
| `MALFORMED_SIGNATURE`: *"Signature-Input is malformed"* | `Signature-Input` couldn't be parsed, is missing `keyid` or `created`, doesn't cover `@method` / `@path` / `@authority`, omits `content-digest` on a request with a body, names a component the request doesn't have, or `Signature` isn't a 64-byte Ed25519 value. | Use `@shelbyb/daywalker-sdk` or verify RFC 9421 formatting: `sig1=("@method" "@path" "@authority" "content-digest");created=...;keyid="...";alg="ed25519"`. |
| `UNSUPPORTED_ALGORITHM`: *"Signature-Input alg must be \"ed25519\""* | `alg` was something other than `ed25519`. | Sign with Ed25519. |
| `SESSION_REVOKED` | The refresh token family was revoked — typically after a refresh token was replayed, or after `POST /api/v1/oauth/revoke`. | Authenticate again with `grant_type=client_credentials`. |

### 403 Forbidden

| Error Code / Message | Root Cause | Solution |
|---|---|---|
| `SERVICE_NOT_GRANTED`: *"None of the services this API token covers are included in the calling client's credentials"* | The validated token and the caller's access token (or signing API key) share no service. Also returned as *"This API token doesn't cover any service"* when the token covers none at all. | Add the service to the caller's API key, or to the validated token (**Also cover these services**, or `additionalServiceIds` on `PATCH /api/v1/tokens/:id`). |
| `DOMAIN_REVOKED`: *"Domain '<domain>' has been revoked"* | The domain your credentials prove was revoked platform-wide (`POST /api/v1/admin/revoke` with `type: "domain"`). | Nothing on your side will fix it; contact an administrator. |
| `SERVICE_REVOKED` | The resolved service is `REVOKED` (permanently disabled). | Nothing to retry. |
| `SERVICE_SUSPENDED` | The resolved service is `SUSPENDED` (temporarily disabled). | Wait for an administrator to lift the suspension. |
| `INVALID_TOKEN` (403, **not** 401) | The token owner lost their entitlement to the *additional* service being resolved. A 401 `INVALID_TOKEN` means a bad token; a 403 means a withdrawn entitlement. | Re-grant the entitlement, or drop the service from the token. |
| `invalid_scope` / `SERVICE_NOT_GRANTED` (token endpoint) | `scope` named a service the credentials don't cover, or that isn't usable right now (inactive, draft, testing, entitlement revoked), or a refresh tried to widen its scope. The response lists the usable `services`. | Request only listed services, or omit `scope` to get all of them. |
| `access_denied` / `DOMAIN_MISMATCH` (token endpoint) | The client's own allowlist doesn't match the signing domain or connecting IP. | Add the domain/IP to the client API key's allowlist. |
| `DOMAIN_MISMATCH`: *"Signed domain '<domain>' is not on this API token's allowlist"* | The request signature was verified for `<domain>`, but that domain is not listed in the token's allowed callers. | In Daywalker Dashboard, navigate to the token, click **Connect**, or edit the token allowlist to include `<domain>` or a matching wildcard `*.<root-domain>`. |
| `DOMAIN_MISMATCH`: *"Caller '<host>' (IP '<ip>') is not allowed for this API token..."* | The caller claimed a hostname in `Origin`/`Referer`/`X-Caller-Origin`, but DNS A/AAAA records do not point to the connecting IP. | Behind CDNs, proxies, or shared clouds (App Platform, Vercel, AWS Lambda), DNS proof fails because egress IP differs from DNS. **Use Ed25519 domain signing with the SDK instead.** |
| `DOMAIN_MISMATCH`: *"Caller IP '<ip>' is not allowed for this API token. The allowlist has domain entries, but the request didn't identify its domain..."* | The token requires specific domains or IPs, but the request sent neither a valid signature nor domain headers. | Sign requests using `@shelbyb/daywalker-sdk`, or add the caller's static IP / CIDR block to the token's allowlist. |
| `Forbidden`: *"Service '<name>' is in draft and cannot be used"* | The target service stage is set to `DRAFT`. | An admin must update the service stage to `TESTING` or `ACTIVE` (`PATCH /api/v1/services/:id`). |
| `Forbidden`: *"Service '<name>' is in testing and only accepts administrator tokens"* | The service stage is `TESTING`, but the token belongs to a standard `USER` account. | Use an API token generated by an `ADMIN` account, or promote the service to `ACTIVE`. |
| `Forbidden`: *"Service '<name>' is currently inactive"* | The service `isActive` flag is `false` or the service is `ARCHIVED`. | An admin must reactivate the service in **Admin → Services**. |

### 429 Too Many Requests

| Header / Response Property | Meaning | Resolution |
|---|---|---|
| `Retry-After: <seconds>` | The number of seconds until the sliding window has room. | Pause outbound requests until the delay elapsed. |
| `X-RateLimit-Remaining: 0` | The per-minute sliding window is exhausted. | Back off requests. In high-concurrency environments, implement token caching, or verify access tokens locally ([section 8](#8-client-credentials-access-tokens--refresh)). |
| `X-RateLimit-Hourly-Remaining: 0` | The per-hour sliding window is exhausted. | Upgrade account tier or request an increase to `rateLimitPerHour` for the service. |

### 500 / 503 Server & Infrastructure Errors

| Symptom | Root Cause | Solution |
|---|---|---|
| `503 Service Unavailable` on `/api/health` | PostgreSQL database connection is down or unreachable. | Verify database connectivity, credentials in `DATABASE_URL`, and SSL parameters (`sslmode=require`). |
| In-memory rate limiting warning | Valkey (`VALKEY_URL`) is disconnected or unreachable. | Check Valkey container / Managed Valkey instance. Note: Daywalker gracefully falls back to local in-memory rate limiting when Valkey is down. |
| `500 Internal Server Error` during validation | Unhandled error in backend data store. | Check server logs for `[Token Validation Error]` stack traces. |

---

## 3. RFC 9421 HTTP Message Signatures & Key Registration

Daywalker uses **RFC 9421** (HTTP Message Signatures) and **RFC 9530** (Content-Digest) for caller domain verification.

### How Key Registration Works

1. **Generate Ed25519 Key Pair**:
   ```bash
   npx daywalker init --domain api.myservice.com
   ```
   This generates a private key (held in `DAYWALKER_SIGNING_KEY`) and publishes the public key to Daywalker:
   ```bash
   POST /api/v1/keys/register
   Authorization: Bearer <DAYWALKER_API_KEY>
   Content-Type: application/json

   {
     "keyId": "key_ed25519_2026_10",
     "domain": "api.myservice.com",
     "publicKey": {
       "kty": "OKP",
       "crv": "Ed25519",
       "x": "..."
     }
   }
   ```
2. **Key Rotation & Lifecycle**:
   - Registering a new key marks existing active keys as `ROTATING`.
   - Keys with private parameters (`d`) are strictly rejected.
   - If the API key has an allowlist, the domain must be covered by that allowlist.

### Signature Base Verification Checklist

When building signatures manually (without the SDK), the following components must be covered:

```http
"@method": POST
"@path": /api/v1/tokens/validate
"@authority": auth.daywalker.dev
"content-digest": sha-256=:<base64-digest>:
"@signature-params": ("@method" "@path" "@authority" "content-digest");created=1791561867;keyid="key_1";alg="ed25519"
```

Common pitfalls:
- **`@path`**: Path only (`/api/v1/tokens/validate`), no query parameters.
- **`@authority`**: Lowercase host header without protocol (e.g. `auth.daywalker.dev`, not `https://auth.daywalker.dev`).
- **`content-digest`**: Must match raw body bytes exactly. If body is empty (`""`), `content-digest` is omitted from the components.
- **Clock Skew**: `created` timestamp must be integer seconds within ±300s of Daywalker's server clock.

---

## 4. Caller Allowlists: IPs, CIDR, Domains & DNS

A token with an **empty allowlist** accepts requests from any caller. When allowlist entries are defined, Daywalker strictly evaluates access:

| Allowlist Type | Example | Verification Mechanism |
|---|---|---|
| **IP Address** | `203.0.113.7` | Compared directly against `CLIENT_IP_HEADER` (`do-connecting-ip` on DigitalOcean) or trusted proxy hop. |
| **CIDR Range** | `198.51.100.0/24` | Evaluates if connecting IP falls within subnet. |
| **Domain** | `api.myservice.com` | Verified via **Ed25519 HTTP Signature** (recommended) or DNS A/AAAA lookup. |
| **Wildcard Domain** | `*.myservice.com` | Verified via Ed25519 HTTP Signature for any matching subdomain (e.g., `srv1.myservice.com`). |
| **Wildcard All** | `*` | Matches all callers. |

### Why DNS Verification Often Fails in Production

If a token has a domain entry `myservice.com` and you rely on DNS instead of Ed25519 signing:
- Daywalker looks up DNS records for `myservice.com`.
- It compares the resolved IP with the request's connecting IP (`do-connecting-ip`).
- **If your service runs on DigitalOcean App Platform, Vercel, AWS Lambda, Cloudflare Workers, or behind a NAT/CDN, the outbound egress IP is dynamic and does NOT match the inbound DNS record.**
- **Fix**: Use `@shelbyb/daywalker-sdk` to sign requests using Ed25519 keys.

---

## 5. Service Lifecycle Stages (DRAFT & TESTING)

Services in Daywalker support pre-release lifecycle stages:

```
[DRAFT] ───► [TESTING] ───► [ACTIVE] ───► [INACTIVE / ARCHIVED]
                                └───► [SUSPENDED] / [REVOKED]
```

### Stage Rules & Troubleshooting

1. **`DRAFT` Stage**:
   - Hidden from non-admin users in `/api/v1/services`.
   - **Never validates tokens** (returns `403 Forbidden: Service is in draft and cannot be used`), even for admin tokens.
   - Use `PATCH /api/v1/services/:id` with `status: "TESTING"` or `status: "ACTIVE"` to enable validation.

2. **`TESTING` Stage**:
   - Hidden from non-admin users.
   - **Validates tokens owned by `ADMIN` users only.**
   - If a standard `USER` token attempts validation against a `TESTING` service, it returns `403 Forbidden: Service is in testing and only accepts administrator tokens`.
   - Successful validation responses include `"stage": "testing"` in JSON and the `X-Service-Stage: testing` header.

3. **`ACTIVE` Stage**:
   - Fully accessible to all entitled users and tokens.

4. **`INACTIVE` / `ARCHIVED`**:
   - Validation returns `403 Forbidden: Service is currently inactive`.

5. **`SUSPENDED` / `REVOKED`**:
   - Checked *before* the stage and active checks: validation returns `403 SERVICE_SUSPENDED` (temporary) or `403 SERVICE_REVOKED` (permanent), and no `licenseKey` is derived.
   - An admin changes these with `POST /api/v1/admin/services/:id/status`. See [Service lifecycle](https://auth.daywalker.dev/docs/service-lifecycle).

---

## 6. Rate Limiting (Sliding Window Mechanics)

Daywalker uses atomic sliding-window rate limiting backed by Valkey (with in-memory fallback):

- **Two Simultaneous Windows**:
  1. Per-minute limit (`rateLimitPerMinute`, fallback tier / 60)
  2. Per-hour limit (`rateLimitPerHour`, fallback tier / 1,000)
- **Atomic Deduction**: A request only counts against the windows if **both** limits have remaining capacity.
- **Sliding Counter**:
  - The window does not reset at the top of the minute or hour.
  - As individual requests roll past 60 seconds (or 3,600 seconds), capacity continuously recovers.
- **Always applied**: both windows are evaluated on every `POST /api/v1/tokens/validate` call, whichever credential the caller presents. `X-Client-Id` / `X-Client-Secret` authenticate the management API in place of a user session; they do **not** lift a token's validation rate limits.

### Best Practices for High-Volume Services

If your service experiences 429 errors:
1. **Cache Validations**: Cache valid token responses in your application memory for 30–60 seconds.
2. **Verify access tokens locally**: Get an access token from `POST /api/v1/oauth/token` and verify it against the JWKS without making a network call for every request.
3. **Respect `Retry-After`**: Parse the `Retry-After` header and delay retries using exponential backoff with jitter.

---

## 7. `@shelbyb/daywalker-sdk` Troubleshooting

### Environment Variables Checklist

Ensure your service environment has all required variables set:

```env
# Required for token validation and signing:
DAYWALKER_API_KEY="srv_live_..."
DAYWALKER_DOMAIN="api.myservice.com"
DAYWALKER_SIGNING_KEY='{"kty":"OKP","crv":"Ed25519","d":"...","x":"..."}'

# Optional: Custom Daywalker API Host (defaults to https://auth.daywalker.dev)
DAYWALKER_API_URL="https://auth.daywalker.dev"
```

### CLI Setup (`init` & `check`) Issues

#### 1. `npx daywalker init` Fails with 401 Unauthorized
- **Cause**: `DAYWALKER_API_KEY` is missing or invalid.
- **Fix**: Create a token in Daywalker Dashboard, then run:
  ```bash
  export DAYWALKER_API_KEY="srv_live_..."
  npx daywalker init --domain myservice.com
  ```

#### 2. `npx daywalker check` Reports Domain Not Connected
- **Cause**: The key is registered, but the token's allowlist does not yet include the domain.
- **Fix**:
  1. Open Daywalker Dashboard → Tokens.
  2. Locate the token and click **Connect**.
  3. Enter your domain (`myservice.com`) and confirm.

#### 3. Setting DigitalOcean App Platform Variables
- Use the built-in flag to automatically set environment variables on your DigitalOcean App:
  ```bash
  npx daywalker init --domain myservice.daywalker.dev --do-app <do-app-id-or-name>
  ```

### Next.js, Serverless & Container Pitfalls

#### Internal Bind Address Issue (`0.0.0.0:3000` or `localhost`)
In Next.js or containerized applications, deriving origin automatically from `request.nextUrl.origin` returns internal addresses (`http://0.0.0.0:3000`).
- **Fix**: Explicitly specify `DAYWALKER_DOMAIN="myservice.com"` in environment variables. Do not rely on dynamic host derivation.

#### Container Clock Skew
Containers running on Docker Desktop (especially on macOS/Windows after machine sleep) can suffer clock drift, leading to `STALE_SIGNATURE` (401).
- **Fix**: Restart Docker Desktop or sync time in the container (`ntpdate pool.ntp.org` / `chrony`).

### Browser vs. Server-Side Validation

⚠️ **NEVER expose `DAYWALKER_SIGNING_KEY` in client-side / browser code.**

- If your frontend needs to validate a token:
  - Send the token to your own backend (e.g. Next.js API route / Server Action).
  - Let your backend perform the signed validation against Daywalker.
  - Return the authorized result to the frontend.

---

## 8. Client Credentials, Access Tokens & Refresh

Your service authenticates once with its client credentials (API key + registered signing key) and works from a short-lived access token that it refreshes. See the [README](./README.md#client-credentials-flow) for the full flow.

1. **Get tokens**:
   ```bash
   POST https://auth.daywalker.dev/api/v1/oauth/token
   Authorization: Bearer <DAYWALKER_API_KEY>
   DPoP: <proof_jwt>
   # + RFC 9421 Signature headers; body: {"grant_type":"client_credentials"}
   ```
   Returns `access_token`, `token_type: "DPoP"`, `refresh_token`, `expires_in`, `refresh_expires_in`, `services`.
2. **Refresh** (no signature needed, but DPoP proof from the same key is required):
   ```bash
   POST https://auth.daywalker.dev/api/v1/oauth/token
   DPoP: <proof_jwt>
   {"grant_type":"refresh_token","refresh_token":"<refresh_token>"}
   ```
   Returns a new access token **and a new refresh token**; always store the new one. A refresh token works once: sending an old one again is treated as theft and revokes the whole session family (`invalid_grant`, and access tokens then return `SESSION_REVOKED`), so never refresh from two places at the same time.
3. **Verify offline**: fetch the JWKS from `https://auth.daywalker.dev/.well-known/jwks.json` and verify the EdDSA JWT with a standard library (such as `jose`) using a strict algorithm allow-list (`["EdDSA"]`), `issuer: "https://auth.daywalker.dev"`, `typ: "at+jwt"`, your own slug as the `audience`, and `clockTolerance` of at most 30 seconds. Never decode a token without verifying it. The `user` claim holds the user's public UUID (`user.id`), `name` and `email`. Access tokens last 5–15 minutes.
4. **Which services does the access token cover?** Its `services` claim (also `aud`, and the `services` field of the response) lists every service slug the API key covers and may use. A token that doesn't list your service is rejected (`aud` mismatch). Services that are inactive, `DRAFT`, `TESTING` (non-admin owner), or no longer entitled are left out of the list. To narrow it, send `"scope": "my-service"`.
5. **Session ends** when the API key is revoked, the signing key is removed, the allowlist stops matching, a refresh token is replayed, the client calls `POST /api/v1/oauth/revoke`, or after 30 days. Then sign in again with `grant_type=client_credentials`.
6. **Is this token still live?** Local JWKS verification cannot tell you: an access token stays cryptographically valid for its whole 5–15 minute lifetime even after its session was revoked. Ask `POST /api/v1/oauth/introspect` (RFC 7662) instead — see [section 9](#9-diagnostic-tools--testing-recipes).
7. **Retiring a session yourself**: `POST /api/v1/oauth/revoke` (RFC 7009) revokes the whole refresh-token family the presented token belongs to, which kills its refresh token and every access token issued from it. Only the client the session was issued to may revoke it, and the response is always `200` with an empty body — so a `200` is not confirmation that the token existed. Confirm with introspection.

All three endpoints, plus the JWKS URL and the supported grants and DPoP algorithms, are advertised at `GET /.well-known/oauth-authorization-server` (RFC 8414).

---

## 9. Diagnostic Tools & Testing Recipes

### Manual cURL Validation (Unsigned / IP Allowlist)

```bash
curl -X POST https://auth.daywalker.dev/api/v1/tokens/validate \
  -H "Content-Type: application/json" \
  -d '{"token": "srv_live_your_token_here"}'
```

### Is a Token Still Live? (Introspection)

After a revocation — yours, an administrator's, or a refresh-token replay — an access token keeps verifying against the JWKS until it expires. `POST /api/v1/oauth/introspect` is the way to find out whether it is actually still usable. Authenticate as you would anywhere else (a DPoP access token, or an RFC 9421 signed request):

```bash
curl -X POST https://auth.daywalker.dev/api/v1/oauth/introspect \
  -H "Authorization: DPoP $ACCESS_TOKEN" \
  -H "DPoP: $DPOP_PROOF" \
  -H "Content-Type: application/json" \
  -d '{"token":"<token to check>","token_type_hint":"access_token"}'
```

Anything unknown, expired, rotated out, or revoked comes back as the bare `{"active": false}`, which never reveals whether such a token ever existed. Responses are `Cache-Control: no-store`.

### Checking Platform & Integration Status

Anyone can check coarse platform health — use it to tell whether a failure is yours or ours:
```bash
curl https://auth.daywalker.dev/api/v1/status
```
Each component reports `operational`, `degraded`, or `down`; the same information is rendered as a page at [`/status`](https://auth.daywalker.dev/status). `GET /api/health` additionally reports `version`, `commit`, `environment`, and `uptime` for the instance that answered.

Admins can see the per-integration detail for PostgreSQL, Valkey, Stripe, SMTP, and Twilio:
```bash
curl -X GET https://auth.daywalker.dev/api/v1/admin/status?refresh=1 \
  -H "Authorization: Bearer <ADMIN_SESSION_TOKEN>"
```

### Validating with the SDK in TypeScript

```typescript
import { daywalker } from "@shelbyb/daywalker-sdk";

async function checkAccess(userToken: string) {
  try {
    const client = daywalker();
    const result = await client.validateToken({
      token: userToken,
    });

    if (result.valid) {
      console.log(`Token valid! User ID: ${result.userId}, Token: ${result.tokenName}`);
      console.log(`Rate limit remaining: ${result.rateLimit.remaining}/${result.rateLimit.limit}`);
      return true;
    } else {
      console.warn(`Validation failed: ${result.error} - ${result.message}`);
      return false;
    }
  } catch (err) {
    console.error("Daywalker validation error:", err);
    return false;
  }
}
```

### Quick Verification Checklist Before Deploying

- [ ] `DAYWALKER_API_KEY` is set and active.
- [ ] `DAYWALKER_SIGNING_KEY` is set as a secure environment variable.
- [ ] `DAYWALKER_DOMAIN` matches the public hostname of the service.
- [ ] Domain is registered and marked **Connected** on the token's allowlist.
- [ ] Target service lifecycle status is `ACTIVE` (or `TESTING` if testing with an admin token).
- [ ] System clock on the host server is synchronized via NTP.

### DPoP errors

| Code | Meaning and fix |
|---|---|
| `DPOP_REQUIRED` | DPoP is mandatory. Token requests and refreshes need a `DPoP` proof; access tokens must be sent as `Authorization: DPoP <token>` with a `DPoP` proof header from the key the token is bound to (refresh: a proof at the token endpoint). |
| `INVALID_DPOP_PROOF` | The proof failed: wrong `htm`/`htu` (use the public URL, no query), missing/incorrect `ath` (base64url SHA-256 of the access token), `iat` older than 60 s, `typ` not `dpop+jwt`, unsupported `alg` (use EdDSA or ES256), a private key in `jwk`, or a different key than the one the token is bound to. |
| `DPOP_REPLAY` | A proof was reused. Generate a new proof (fresh `jti`) per request. |
