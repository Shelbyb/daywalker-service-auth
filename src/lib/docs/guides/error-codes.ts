import { md, type DocPage } from "../types";

export const errorCodes: DocPage = {
  slug: "error-codes",
  title: "Error code reference",
  description: "Every machine-readable error code the API returns, with its HTTP status and the fix.",
  group: "Operations",
  apiTag: "Token Validation",
  body: md(`
# How to read an error

Every failure returns JSON with an ¦error¦ field and a human ¦message¦. Treat ¦error¦ as the stable, machine-readable value and ¦message¦ as something to log, never to match on. Three spellings exist and each belongs to a different part of the API:

- ¦SCREAMING_SNAKE_CASE¦ on token validation and config bundles, for example ¦SERVICE_SUSPENDED¦.
- OAuth 2.0 lowercase codes on the token endpoint, for example ¦invalid_grant¦, usually with an extra ¦code¦ field carrying the SCREAMING_SNAKE detail.
- lowercase ¦snake_case¦ on the signing key endpoints, for example ¦domain_not_allowed¦.

A handful of older endpoints still return a human phrase in ¦error¦ (¦Unauthorized¦, ¦Forbidden¦, ¦Not Found¦, ¦Bad Request¦, ¦Conflict¦, ¦Internal Server Error¦). Those are listed too, because you will see them.

> Validation responses also carry ¦valid: false¦. The endpoint is public, so a ¦401¦ there is a verdict about the token you sent, not a missing login. See [Troubleshooting](/docs/troubleshooting).

# Validating a token

¦POST /api/v1/tokens/validate¦. These describe the **user's API token**.

| ¦error¦ | Status | Meaning | Fix |
|---|---|---|---|
| ¦INVALID_REQUEST¦ | 400 | No ¦token¦ in the request body, or the body wasn't a JSON object. | Send ¦{"token":"…"}¦ as JSON. |
| ¦INVALID_TOKEN¦ | 401 | The token doesn't match the expected format, or no such token exists. | Check you are sending the end user's API token verbatim. |
| ¦REVOKED¦ | 401 | The token was revoked. | Issue a new token. |
| ¦EXPIRED¦ | 401 | The token's ¦expiresAt¦ has passed, or its stored status is ¦EXPIRED¦. | Issue a new token. |
| ¦DOMAIN_REVOKED¦ | 403 | The domain your credentials prove has been revoked platform-wide. | Contact an administrator; nothing on your side will fix it. |
| ¦DOMAIN_MISMATCH¦ | 403 | The token has an allowlist and the caller didn't match it, or your signed domain isn't registered for the resolved service. | Add the domain or IP to the token's allowlist, or sign from a registered domain. See [Caller allowlists](/docs/caller-allowlists). |
| ¦SERVICE_NOT_GRANTED¦ | 403 | The token covers no service, or no service it covers is also covered by your credentials. | Add the service to the token or widen your credentials. See [One token, several services](/docs/multiple-services). |
| ¦SERVICE_REVOKED¦ | 403 | The resolved service has been revoked. | Nothing to retry. See [Service lifecycle](/docs/service-lifecycle). |
| ¦SERVICE_SUSPENDED¦ | 403 | The resolved service is suspended. | Wait for an administrator to lift the suspension. |
| ¦INVALID_TOKEN¦ | 403 | The token owner lost their entitlement to this additional service. Note the status: 401 means a bad token, 403 means a withdrawn entitlement. | Re-grant the entitlement, or drop the service from the token. |
| ¦Forbidden¦ | 403 | The service is in ¦DRAFT¦, is in ¦TESTING¦ and the token owner isn't an administrator, or the service is inactive. Read ¦message¦ to tell these apart. | See [Service lifecycle](/docs/service-lifecycle). |
| ¦RATE_LIMITED¦ | 429 | The per-minute or per-hour window for this token on this service is full. The body adds ¦retryAfter¦, ¦rateLimit¦ and ¦rateLimitHourly¦. | Back off until ¦Retry-After¦. See [Rate limits](/docs/rate-limits). |
| ¦Internal Server Error¦ | 500 | Something failed inside the validation handler. | Retry; if it persists, report it. |

# Proving who is calling

These come back from whichever credential you presented: a DPoP access token or an RFC 9421 signed request. They are returned verbatim by ¦POST /api/v1/tokens/validate¦ and ¦POST /api/v1/services/{slug}/bundle¦, and appear as the ¦code¦ field on ¦POST /api/v1/oauth/token¦. They describe **your** credentials, not the user's token.

| ¦error¦ or ¦code¦ | Status | Meaning | Fix |
|---|---|---|---|
| ¦MISSING_AUTHORIZATION¦ | 401 | A signature was sent without ¦Authorization: Bearer <API key>¦. | Send your API key alongside the signature. |
| ¦MISSING_SIGNATURE¦ | 401 | Only one of ¦Signature-Input¦ and ¦Signature¦ was present, or the token endpoint got no signature at all. | Send both headers. See [Request signing](/docs/request-signing). |
| ¦INVALID_API_KEY¦ | 401 | The API key is unknown, revoked or expired, or the credentials behind an access token stopped being valid. | Check ¦DAYWALKER_API_KEY¦ and that the key is still active. |
| ¦MALFORMED_SIGNATURE¦ | 401 | ¦Signature-Input¦ couldn't be parsed, is missing ¦keyid¦ or ¦created¦, doesn't cover ¦@method¦, ¦@path¦ and ¦@authority¦, omits ¦content-digest¦ on a request with a body, names a component the request doesn't have, or ¦Signature¦ isn't a 64-byte Ed25519 value. | Let the SDK build the signature. |
| ¦UNSUPPORTED_ALGORITHM¦ | 401 | ¦alg¦ wasn't ¦ed25519¦. | Sign with Ed25519. |
| ¦STALE_SIGNATURE¦ | 401 | ¦created¦ is more than 300 seconds from the server clock. | Sync your clock with NTP. |
| ¦DIGEST_MISMATCH¦ | 400 | ¦Content-Digest¦ is missing on a request with a body, or doesn't match the bytes sent. | Digest the exact bytes you transmit, after serialisation. |
| ¦UNKNOWN_KEY¦ | 401 | No active key with that ¦keyid¦ is registered for the service. | Run ¦npx daywalker init¦ to register the key. |
| ¦INVALID_SIGNATURE¦ | 401 | Verification failed: the body, path or domain differs from what was signed, or the keys don't match. | Re-register the key and sign the request you actually send. |
| ¦REPLAY_DETECTED¦ | 401 | That exact signature was already used. | Sign every request fresh; never cache the headers. |
| ¦ACCESS_TOKEN_EXPIRED¦ | 401 | The access token is past its lifetime. | Refresh it with ¦grant_type=refresh_token¦. |
| ¦INVALID_ACCESS_TOKEN¦ | 401 | The access token failed verification. | Get a new one. See [Client credentials](/docs/client-credentials). |
| ¦DPOP_REQUIRED¦ | 401 or 400 | The token isn't DPoP-bound, the ¦Authorization¦ scheme wasn't ¦DPoP¦, no ¦DPoP¦ header was sent, or a refresh presented a proof from a different key. | Send ¦Authorization: DPoP <token>¦ with a fresh proof from the bound key. |
| ¦INVALID_DPOP_PROOF¦ | 401 or 400 | The proof is malformed, embeds a private key, is too old, has a bad ¦jti¦, or its ¦htm¦, ¦htu¦, ¦ath¦ or key thumbprint doesn't match. | Mint one proof per request for that exact method and URL. |
| ¦DPOP_REPLAY¦ | 401 or 400 | That proof's ¦jti¦ was already used. | Use a new ¦jti¦ every time. |
| ¦SESSION_REVOKED¦ | 401 | The refresh token family was revoked, typically after a refresh token was replayed. | Authenticate again with your client credentials. |

# Getting an access token

¦POST /api/v1/oauth/token¦ follows RFC 6749: ¦error¦ is lowercase, and most failures add a ¦code¦ field from the table above. Responses are always ¦Cache-Control: no-store¦.

| ¦error¦ | Status | ¦code¦ | Meaning |
|---|---|---|---|
| ¦invalid_request¦ | 400 | — | The body was neither a JSON object nor form-encoded, or ¦expires_in¦ wasn't a number. |
| ¦invalid_scope¦ | 400 | — | ¦scope¦ wasn't a space-delimited list of service slugs, was empty, or named more than 50 services. |
| ¦invalid_scope¦ | 403 | ¦SERVICE_NOT_GRANTED¦ | Your credentials can't be used for the requested slugs. The body lists the ones they can in ¦services¦. |
| ¦invalid_dpop_proof¦ | 400 | ¦DPOP_REQUIRED¦, ¦INVALID_DPOP_PROOF¦ or ¦DPOP_REPLAY¦ | DPoP is mandatory on every grant and refresh. |
| ¦invalid_client¦ | 401 | ¦MISSING_SIGNATURE¦, ¦INVALID_API_KEY¦ or any signature code | ¦grant_type=client_credentials¦ needs a signed request plus a live API key. |
| ¦invalid_grant¦ | 400 | — | The refresh token is invalid or expired, its credentials are no longer valid, it isn't DPoP-bound, it was already used (which revokes the whole session), or the session has ended. |
| ¦unsupported_grant_type¦ | 400 | — | ¦grant_type¦ must be ¦client_credentials¦ or ¦refresh_token¦. |
| ¦access_denied¦ | 403 | ¦DOMAIN_REVOKED¦ | The domain behind these credentials was revoked. |
| ¦access_denied¦ | 403 | ¦DOMAIN_MISMATCH¦ | The API key's own allowlist didn't match this request. It is checked on every grant and every refresh. |
| ¦access_denied¦ | 403 | ¦SERVICE_REVOKED¦ | A requested service, or every service these credentials cover, has been revoked. |
| ¦access_denied¦ | 403 | ¦SERVICE_INACTIVE¦ | No covered service is usable right now. ¦unavailable¦ lists each slug with a reason: ¦revoked¦, ¦suspended¦, ¦inactive¦, ¦draft¦, ¦testing¦ or ¦not_entitled¦. |
| ¦access_denied¦ | 403 | ¦INVALID_API_KEY¦ | The owner of these credentials no longer exists. |

# Signing keys

¦POST /api/v1/keys/register¦, ¦GET /api/v1/keys¦ and ¦DELETE /api/v1/keys/{keyId}¦ authenticate with a plain ¦Authorization: Bearer <API key>¦ and use lowercase codes.

| ¦error¦ | Status | Meaning | Fix |
|---|---|---|---|
| ¦missing_api_key¦ | 401 | No ¦Authorization: Bearer¦ header. | Send ¦DAYWALKER_API_KEY¦. |
| ¦invalid_api_key¦ | 401 | The API key is unknown, deleted, revoked or expired. | Use a live key. |
| ¦invalid_json¦ | 400 | The registration body wasn't valid JSON. | Send a JSON object. |
| ¦invalid_key_id¦ | 400 | ¦keyId¦ must be 1 to 64 characters of ¦A-Z a-z 0-9 . _ -¦, and is required in the delete path. | Fix the key id. |
| ¦invalid_domain¦ | 400 | ¦domain¦ must be a valid hostname, and is required on ¦GET /api/v1/keys¦. | Send a bare hostname, no scheme or port. |
| ¦invalid_public_key¦ | 400 | ¦publicKey¦ must be a **public** Ed25519 JWK with ¦kty¦ ¦OKP¦, ¦crv¦ ¦Ed25519¦ and a usable ¦x¦, and must not carry ¦d¦. | Never send the private key. |
| ¦invalid_instance_id¦ | 400 | ¦instanceId¦ must be 1 to 64 characters of ¦A-Z a-z 0-9 . _ -¦. | Fix or omit it. |
| ¦invalid_ttl_seconds¦ | 400 | ¦ttlSeconds¦ must be a whole number between 3600 and 2592000. | Pick a value in range. |
| ¦invalid_expires_at¦ | 400 | ¦expiresAt¦ must be an ISO date-time string in the future. | Send a future ISO timestamp. |
| ¦domain_not_allowed¦ | 403 | The domain isn't on the API key's allowlist. | Add it, or a wildcard, to the key's allowed origins. |
| ¦key_not_found¦ | 404 | No signing key with that ¦keyId¦ exists for this service. | Check the key id. |
| ¦KEY_ID_CONFLICT¦ | 409 | A **different** public key is already registered under that ¦keyId¦. Re-registering the same key is fine. | Rotate with a new ¦keyId¦. |
| ¦KEY_LIMIT_REACHED¦ | 409 | The domain already has 20 active or rotating keys. | Revoke keys you no longer use. |
| ¦internal_error¦ | 500 | Registering, listing or revoking failed. | Retry, then report it. |

# Config bundles

¦POST /api/v1/services/{slug}/bundle¦ needs client credentials and returns SCREAMING_SNAKE codes. Every response is ¦Cache-Control: no-store¦.

| ¦error¦ | Status | Meaning |
|---|---|---|
| ¦INVALID_REQUEST¦ | 400 | No service identifier or slug in the path. |
| ¦UNAUTHORIZED¦ | 401 | No client credentials at all. Any invalid credential returns its own code from the caller table instead. |
| ¦INVALID_CREDENTIALS¦ | 401 | The credentials verified but carry no key id, so no license key can be derived. |
| ¦SERVICE_NOT_GRANTED¦ | 403 | Your credentials don't cover that service. |
| ¦DOMAIN_REVOKED¦ | 403 | The domain behind your credentials was revoked. |
| ¦DOMAIN_MISMATCH¦ | 403 | Your signed domain isn't registered for this service. |
| ¦SERVICE_REVOKED¦ | 403 | The service has been revoked. The rejection is written to the audit log. |
| ¦SERVICE_SUSPENDED¦ | 403 | The service is suspended. |
| ¦SERVICE_INACTIVE¦ | 403 | The service is inactive or archived. |
| ¦SERVICE_NOT_FOUND¦ | 404 | No service matches that slug or id. Note that the admin endpoints use ¦NOT_FOUND¦ for the same situation. |

See [Config bundles](/docs/config-bundles) for what the sealed payload contains.

# Service catalog and admin endpoints

The catalog and management routes predate the code convention and mostly answer with a phrase in ¦error¦.

| ¦error¦ | Status | Where it comes from |
|---|---|---|
| ¦Unauthorized¦ | 401 | No session JWT and no client credentials, unknown client id, a secret mismatch, or client credentials that are expired or not ¦ACTIVE¦. |
| ¦Forbidden¦ | 403 | Administrator access required, a caller origin that isn't whitelisted for those client credentials, a missing scope, a service exclusive to other billing tiers, or a service you aren't entitled to. |
| ¦Not Found¦ | 404 | The service doesn't exist, or it is ¦DRAFT¦ or ¦TESTING¦ and you aren't an administrator. Hidden services deliberately return 404 rather than 403 so they can't be enumerated. |
| ¦Bad Request¦ | 400 | A missing ¦name¦ or ¦slug¦, an unrecognised ¦status¦, ¦additionalServiceIds¦ that isn't an array of ids, more than 20 additional services, or adding a service that is inactive or archived. |
| ¦Conflict¦ | 409 | A service with that slug already exists. |
| ¦Internal Server Error¦ | 500 | Listing services or entitlements failed. |

The admin revoke and status routes use codes instead:

| ¦error¦ | Status | Meaning |
|---|---|---|
| ¦INVALID_REQUEST¦ | 400 | The body wasn't valid JSON, ¦type¦ or ¦target¦ is missing, the revocation type isn't ¦service¦, ¦key¦, ¦token¦ or ¦domain¦, or the service status isn't a known one. |
| ¦NOT_FOUND¦ | 404 | No service or API token matches the target. |
| ¦INTERNAL_ERROR¦ | 500 | The revocation, status change or secret rotation failed. |

# Codes you will only see in logs

Some rejections are recorded against the token's usage log under a reason code that is **not** the ¦error¦ the caller receives. Look for these when reading usage logs or the dashboard, not in your client code.

| Logged reason | What the caller actually gets |
|---|---|
| ¦STAGE_REJECTION¦ | ¦403 Forbidden¦ because the service is ¦DRAFT¦, or ¦TESTING¦ without an administrator-owned token. |
| ¦SERVICE_INACTIVE¦ | ¦403 Forbidden¦ because the service is inactive. |
| ¦NOT_ENTITLED¦ | ¦403 INVALID_TOKEN¦ because the owner lost the entitlement. |
| ¦DOMAIN_MISMATCH¦, ¦DOMAIN_REVOKED¦, ¦SERVICE_NOT_GRANTED¦, ¦SERVICE_REVOKED¦, ¦SERVICE_SUSPENDED¦, ¦RATE_LIMITED¦ | The same code, logged as well as returned. |

# Handling errors in code

Switch on ¦error¦ and group by what you can do about it: retry after a wait, refresh your credentials, or give up.

¦¦¦typescript
const res = await fetch(url, { method: "POST", body });
const data = await res.json();

if (!res.ok) {
  switch (data.error) {
    case "RATE_LIMITED":
      await sleep((data.retryAfter ?? 60) * 1000);
      break;
    case "ACCESS_TOKEN_EXPIRED":
    case "DPOP_REQUIRED":
    case "INVALID_DPOP_PROOF":
    case "DPOP_REPLAY":
    case "SESSION_REVOKED":
      await refreshCredentials();
      break;
    default:
      throw new Error(¦¡{res.status} ¡{data.error}: ¡{data.message}¦);
  }
}
¦¦¦

Management calls made with the SDK throw ¦DaywalkerManagementError¦, which carries the HTTP ¦status¦ and the API error ¦code¦, so you can switch on ¦err.code¦ the same way.

# See also

- [Troubleshooting](/docs/troubleshooting) walks through the messages you hit most often.
- [Validating tokens](/docs/validating-tokens) lists every check in the order it runs.
- The [API reference](/docs/api) shows the full response body for each endpoint.
`),
};
