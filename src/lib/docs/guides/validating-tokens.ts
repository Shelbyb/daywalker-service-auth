import { HOST, md, type DocPage } from "../types";

export const validatingTokens: DocPage = {
  slug: "validating-tokens",
  title: "Validating tokens",
  description: "Call POST /api/v1/tokens/validate: the request, responses and every check in order.",
  group: "Token validation",
  apiTag: "Token Validation",
  body: md(`
# Request and response

¦POST /api/v1/tokens/validate¦ is public: the user's token in the JSON body is the credential. Caller identity is optional but required when the token has an allowlist, and is asserted only through headers (never body fields).

¦¦¦bash curl
curl -X POST ${HOST}/api/v1/tokens/validate \\
  -H "Content-Type: application/json" \\
  -H "Authorization: DPoP $ACCESS_TOKEN" \\
  -H "DPoP: $DPOP_PROOF" \\
  -d '{"token": "srv_live_…"}'
¦¦¦

¦¦¦javascript Node.js
// accessToken and dpopProof come from the client credentials flow (see Client credentials)
const res = await fetch("${HOST}/api/v1/tokens/validate", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    Authorization: ¦DPoP ¡{accessToken}¦,
    DPoP: dpopProof,
  },
  body: JSON.stringify({ token: incomingUserToken }),
});
const result = await res.json();
¦¦¦

¦¦¦typescript Node.js SDK
import { daywalker } from "@shelbyb/daywalker-sdk";

// Gets and refreshes the access token and DPoP proofs for you
const result = await daywalker().validateToken({ token: incomingUserToken });
if (!result.valid) console.warn("Rejected", result.error, result.message);
¦¦¦

¦¦¦python Python
import requests

res = requests.post(
    "${HOST}/api/v1/tokens/validate",
    headers={"Authorization": f"DPoP {access_token}", "DPoP": dpop_proof},
    json={"token": incoming_user_token},
)
result = res.json()
¦¦¦

¦¦¦go Go
body, _ := json.Marshal(map[string]string{"token": incomingUserToken})
req, _ := http.NewRequest("POST", "${HOST}/api/v1/tokens/validate", bytes.NewReader(body))
req.Header.Set("Content-Type", "application/json")
req.Header.Set("Authorization", "DPoP "+accessToken)
req.Header.Set("DPoP", dpopProof)
res, err := http.DefaultClient.Do(req)
¦¦¦

¦¦¦ruby Ruby
require "net/http"
require "json"

uri = URI("${HOST}/api/v1/tokens/validate")
req = Net::HTTP::Post.new(uri, "Content-Type" => "application/json",
                          "Authorization" => "DPoP #{access_token}", "DPoP" => dpop_proof)
req.body = { token: incoming_user_token }.to_json
res = Net::HTTP.start(uri.host, uri.port, use_ssl: true) { |http| http.request(req) }
result = JSON.parse(res.body)
¦¦¦

The Authorization headers are optional when the token has no allowlist: send only the body. Only the Node.js SDK obtains the access token and DPoP proofs for you; the other tabs assume you already have them (see [Client credentials](/docs/client-credentials)). Python, Go and Ruby can instead sign the request per [RFC 9421](/docs/request-signing); runnable examples are in the [SDK repository](https://github.com/Shelbyb/daywalker-sdk/tree/main/examples).

> Getting **401** with only the token in the body? The token is unknown, revoked, expired, or its format is wrong: the response body's ¦error¦ says which. Authorization headers are **optional** on this endpoint.

A successful response (¦200¦):

¦¦¦json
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
¦¦¦

A token covering several services also returns ¦"services": [...]¦. A rejection (here ¦429¦):

¦¦¦json
{
  "valid": false,
  "error": "RATE_LIMITED",
  "message": "Rate limit of 60 req/min exceeded for service 'my-service'",
  "retryAfter": 12,
  "rateLimit": { "limit": 60, "remaining": 0, "reset": 1791561879 }
}
¦¦¦

Every response carries ¦X-RateLimit-*¦ (per minute), ¦X-RateLimit-Hourly-*¦ (per hour), ¦RateLimit-*¦ and ¦X-Response-Time¦ headers.

# What is checked, in order

The first failing check decides the response.

| # | Check | Failure |
|---|---|---|
| 1 | ¦token¦ present in the body | ¦400 INVALID_REQUEST¦ |
| 2 | Starts with ¦srv_live_¦, at least 40 characters | ¦401 INVALID_TOKEN¦ |
| 3 | Token digest exists | ¦401 INVALID_TOKEN¦ |
| 4 | Token is ¦ACTIVE¦ | ¦401 REVOKED¦ |
| 5 | Token has not expired | ¦401 EXPIRED¦ |
| 6 | Caller credentials valid, if sent | ¦401 ACCESS_TOKEN_EXPIRED¦ / ¦INVALID_ACCESS_TOKEN¦ / ¦INVALID_SIGNATURE¦ / ¦400 DIGEST_MISMATCH¦ |
| 7 | Caller matches the token's allowlist | ¦403 DOMAIN_MISMATCH¦ |
| 7b | Token and caller share a service | ¦403 SERVICE_NOT_GRANTED¦ |
| 8 | Service is not ¦DRAFT¦; ¦TESTING¦ needs an admin-owned token | ¦403¦ |
| 9 | Service is active | ¦403¦ (also ¦SERVICE_SUSPENDED¦ / ¦SERVICE_REVOKED¦) |
| 10 | Per-minute and per-hour windows have capacity | ¦429 RATE_LIMITED¦ with ¦Retry-After¦ |

# Rate limits

Each token gets two sliding windows **per service**, evaluated atomically in Valkey: per minute (service limit, then the owner's tier, then 60) and per hour (service limit, then tier, then 1,000). A request consumes capacity only if **both** windows allow it, and refused requests count toward neither.

# Caller allowlists

An empty allowlist accepts any verified caller. Otherwise each entry is one of:

| Entry | Example | Matches when |
|---|---|---|
| IP address | ¦203.0.113.7¦ | The connecting IP equals it |
| CIDR range | ¦198.51.100.0/24¦ | The connecting IP is inside it |
| Domain | ¦api.myapp.com¦ | The caller proves the domain (signature or DNS) |
| Wildcard | ¦*.myapp.com¦ | The caller proves a subdomain |
| Any | ¦*¦ | Always |

Domains are proven by [client credentials](/docs/client-credentials), by an [RFC 9421 signed request](/docs/request-signing), or by DNS (the hostname in ¦Origin¦ / ¦X-Caller-Origin¦ resolves to the connecting IP, which fails behind CDNs and serverless proxies).
`),
};
