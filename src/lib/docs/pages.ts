import { markdownSections } from "./markdown";

/** One guide at /docs/<slug>. `#` headings are the page's sections; `¦` stands for a backtick in bodies (see `md`). */
export interface DocPage {
  slug: string;
  title: string;
  description: string;
  group: DocGroup;
  body: string;
  /** Swagger tag on /docs/api that documents the same endpoints. */
  apiTag?: string;
}

export const DOC_GROUPS = ["Getting started", "Token validation", "Authentication", "Operations"] as const;
export type DocGroup = (typeof DOC_GROUPS)[number];

/** Lets bodies use backticks without escaping: write ¦ instead. */
const md = (s: string) => s.replace(/¦/g, "`").replace(/¡/g, "$");

const HOST = "https://auth.daywalker.dev";

export const DOC_PAGES: DocPage[] = [
  {
    slug: "getting-started",
    title: "Getting started",
    description: "Create a token, connect your service and make your first validation call.",
    group: "Getting started",
    apiTag: "Token Management",
    body: md(`
# How it works

Daywalker issues API tokens (¦srv_live_…¦) to your users and lets your services check them. A downstream service (npm package, microservice, backend API) receives a user's token and asks Daywalker whether it is valid, allowed to call from where it is calling, and within its rate limits.

# 1. Get a token

1. Sign in and open **Tokens**.
2. Click **Generate token**, pick the service, and optionally tick **Also cover these services** to make one token work for several services.
3. Copy the secret straight away. It is shown **once**, and only a SHA-256 digest is stored.

# 2. Install the SDK and connect your service

For Node.js we recommend the official npm package, [¦@shelbyb/daywalker-sdk¦](https://www.npmjs.com/package/@shelbyb/daywalker-sdk). It signs requests, gets and refreshes access tokens, creates DPoP proofs and validates tokens for you. The ¦daywalker¦ command-line tool (¦npx daywalker …¦) is **built into the same package**, so there is nothing else to install.

¦¦¦bash
npm install @shelbyb/daywalker-sdk
¦¦¦

Then use the package's ¦init¦ command to generate a signing key and register it for your domain:

¦¦¦bash
npm install @shelbyb/daywalker-sdk
DAYWALKER_API_KEY=srv_live_… npx daywalker init --domain myservice.example.com
¦¦¦

Then open the token in the dashboard and click **Connect** to add the domain to its allowed callers.

# 3. Validate a token

¦¦¦bash curl
curl -X POST ${HOST}/api/v1/tokens/validate \\
  -H "Content-Type: application/json" \\
  -d '{"token": "srv_live_…"}'
¦¦¦

¦¦¦javascript Node.js
const res = await fetch("${HOST}/api/v1/tokens/validate", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ token: incomingUserToken }),
});
const result = await res.json();
if (!result.valid) throw new Error(¦Rejected [¡{result.error}]: ¡{result.message}¦);
¦¦¦

¦¦¦typescript Node.js SDK
import { daywalker } from "@shelbyb/daywalker-sdk";

const client = daywalker(); // reads DAYWALKER_API_KEY, DAYWALKER_DOMAIN, DAYWALKER_SIGNING_KEY
const result = await client.validateToken({ token: incomingUserToken });

if (!result.valid) throw new Error(¦Rejected [¡{result.error}]: ¡{result.message}¦);
¦¦¦

¦¦¦python Python
import requests

res = requests.post(
    "${HOST}/api/v1/tokens/validate",
    json={"token": incoming_user_token},
)
result = res.json()
if not result["valid"]:
    raise RuntimeError(f"Rejected [{result['error']}]: {result['message']}")
¦¦¦

¦¦¦go Go
body, _ := json.Marshal(map[string]string{"token": incomingUserToken})
res, err := http.Post("${HOST}/api/v1/tokens/validate", "application/json", bytes.NewReader(body))
if err != nil {
	return err
}
defer res.Body.Close()
var result struct {
	Valid   bool   ¦json:"valid"¦
	Error   string ¦json:"error"¦
	Message string ¦json:"message"¦
}
json.NewDecoder(res.Body).Decode(&result)
if !result.Valid {
	return fmt.Errorf("rejected [%s]: %s", result.Error, result.Message)
}
¦¦¦

¦¦¦ruby Ruby
require "net/http"
require "json"

res = Net::HTTP.post(
  URI("${HOST}/api/v1/tokens/validate"),
  { token: incoming_user_token }.to_json,
  "Content-Type" => "application/json"
)
result = JSON.parse(res.body)
raise "Rejected [#{result["error"]}]: #{result["message"]}" unless result["valid"]
¦¦¦

Only the Node.js SDK exists today. The curl, Node.js, Python, Go and Ruby tabs call the HTTP API directly. A token with an allowlist also needs caller credentials, see [Validating tokens](/docs/validating-tokens) and [Request signing](/docs/request-signing).

No SDK? See [Validating tokens](/docs/validating-tokens) for the raw HTTP request.

# Next steps

- [Validating tokens](/docs/validating-tokens): request, responses and the checks in order.
- [Client credentials](/docs/client-credentials): how your service authenticates to Daywalker.
- [API reference](/docs/api): every endpoint in Swagger UI.
`).replace(/¡/g, "$"),
  },
  {
    slug: "concepts",
    title: "Key concepts",
    description: "Plain-English explanations of DPoP, request signing, JWTs and the other building blocks.",
    group: "Getting started",
    body: md(`
# The short version

You don't need to understand any of this to use Daywalker: the [SDK](https://www.npmjs.com/package/@shelbyb/daywalker-sdk) does it for you. This page explains **what each piece is** and **why it exists**. Each term has a one-line basics answer, then a short note for senior and staff engineers.

# API key

**Basics:** a secret password for your service, sent when it asks for a token. Keep it on the server only.

**Deeper:** it is only used for the client credentials grant. After that, short-lived access tokens do the work, so a leaked API key is much less useful on its own.

# User token (¦srv_live_…¦)

**Basics:** the token your user's app gives you. You ask Daywalker "is this one valid?"

**Deeper:** an opaque, revocable, per-service token checked server side on every call, so revocation takes effect immediately. It can cover several services and be limited to allowed origins.

# Access token (JWT)

**Basics:** a short-lived pass your service gets after proving who it is. It expires, then you refresh it.

**Deeper:** a signed JWT (¦typ: at+jwt¦, EdDSA) with ¦aud¦, ¦services¦ and ¦service_limits¦ claims. Anyone can verify it offline against the [JWKS](/.well-known/jwks.json). Always allow-list the algorithm and check ¦aud¦ and ¦typ¦.

# Client credentials

**Basics:** how a service (not a person) logs in: API key in, access token out.

**Deeper:** the OAuth 2.0 machine-to-machine grant. See [Client credentials](/docs/client-credentials).

# DPoP (RFC 9449)

**Basics:** a stolen access token is useless without a secret key that never leaves your server. Each request carries a small one-time proof made with that key.

**Deeper:** Demonstrating Proof of Possession binds the token to a public key (¦cnf.jkt¦). The proof JWT covers the method (¦htm¦), URL (¦htu¦), time (¦iat¦), a unique ¦jti¦ to stop replay and, for resource calls, ¦ath¦ (a hash of the token). It turns bearer tokens into sender-constrained ones. Proofs last 60 seconds and are single use.

# Request signing (RFC 9421 and RFC 9530)

**Basics:** your server signs each request with a private key, like a signature on a letter. Daywalker checks it against the public key you registered, which proves the call comes from your domain and wasn't changed on the way.

**Deeper:** an Ed25519 HTTP message signature over ¦@method¦, ¦@path¦, ¦@authority¦ and ¦content-digest¦, with ¦created¦, ¦keyid¦ and a nonce. The body hash (¦Content-Digest: sha-256¦, RFC 9530) means tampering or replay is detected. It is the control behind caller allowlists. See [Request signing](/docs/request-signing).

# Ed25519 and EdDSA

**Basics:** the type of key pair used for signatures. Small, fast and hard to misuse.

**Deeper:** the Edwards-curve signature scheme used for HTTP signatures, DPoP proofs and Daywalker's JWTs. Deterministic signatures avoid the nonce-reuse risk of ECDSA. DPoP also accepts ES256.

# JWKS

**Basics:** a public list of Daywalker's signing keys, so you can check its tokens yourself.

**Deeper:** served at [/.well-known/jwks.json](/.well-known/jwks.json). Cache it, and refetch on an unknown ¦kid¦ to survive key rotation.

# Hashing and digests (SHA-256)

**Basics:** a fingerprint of some data. If the data changes, the fingerprint changes.

**Deeper:** used for ¦Content-Digest¦ (body integrity) and the DPoP ¦ath¦ claim.

# Encryption of config bundles (AES-256-GCM)

**Basics:** a service's configuration is delivered locked, and only your service's license key can open it.

**Deeper:** sealed bundles use AES-256-GCM, an authenticated cipher: a wrong key or modified data fails to decrypt rather than returning garbage. The ¦licenseKey¦ is derived per service. The SDK's ¦fetchBundle()¦ and ¦unsealBundle()¦ handle it.

# TLS (HTTPS)

**Basics:** the lock in the browser. Everything between your server and Daywalker is encrypted.

**Deeper:** required for every call. Signatures and DPoP add application-level proof on top; they don't replace TLS.

# Scopes and services

**Basics:** one token can cover several of your apps, and you can ask for only the ones you need.

**Deeper:** ¦scope¦ narrows a grant to a subset of services (least privilege), and the result is listed in ¦services¦ and ¦aud¦. See [One token, several services](/docs/multiple-services).

# Rate limiting

**Basics:** too many requests in a short time get a ¦429¦. Wait for the ¦Retry-After¦ time and try again.

**Deeper:** limits apply per caller and per token; use backoff with jitter. The SDK retries automatically.
`),
  },
  {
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
  },
  {
    slug: "multiple-services",
    title: "One token, several services",
    description: "Cover multiple services with one token, one signing setup and one allowlist.",
    group: "Token validation",
    apiTag: "Token Management",
    body: md(`
# Why

If you run several services (say ¦gigpulse¦ and ¦devpulse¦) you don't need a token, signing key setup and allowlist per service. Give **one** token a primary service plus any number of additional services.

# Create the token

In the dashboard tick **Also cover these services**, or use the API:

¦¦¦bash curl
curl -X POST ${HOST}/api/v1/tokens \\
  -H "Authorization: Bearer $SESSION_JWT" -H "Content-Type: application/json" \\
  -d '{"name":"Production","serviceId":"<gigpulse-id>","additionalServiceIds":["<devpulse-id>"],
       "allowedOrigins":["gigpulse.example.com","devpulse.example.com"]}'
¦¦¦

¦¦¦javascript Node.js
const res = await fetch("${HOST}/api/v1/tokens", {
  method: "POST",
  headers: { Authorization: ¦Bearer ¡{sessionJwt}¦, "Content-Type": "application/json" },
  body: JSON.stringify({
    name: "Production",
    serviceId: gigpulseId,
    additionalServiceIds: [devpulseId],
    allowedOrigins: ["gigpulse.example.com", "devpulse.example.com"],
  }),
});
¦¦¦

¦¦¦python Python
import requests

res = requests.post(
    "${HOST}/api/v1/tokens",
    headers={"Authorization": f"Bearer {session_jwt}"},
    json={
        "name": "Production",
        "serviceId": gigpulse_id,
        "additionalServiceIds": [devpulse_id],
        "allowedOrigins": ["gigpulse.example.com", "devpulse.example.com"],
    },
)
¦¦¦

¦¦¦go Go
body, _ := json.Marshal(map[string]any{
	"name":                 "Production",
	"serviceId":            gigpulseID,
	"additionalServiceIds": []string{devpulseID},
	"allowedOrigins":       []string{"gigpulse.example.com", "devpulse.example.com"},
})
req, _ := http.NewRequest("POST", "${HOST}/api/v1/tokens", bytes.NewReader(body))
req.Header.Set("Authorization", "Bearer "+sessionJWT)
req.Header.Set("Content-Type", "application/json")
res, err := http.DefaultClient.Do(req)
¦¦¦

¦¦¦ruby Ruby
require "net/http"
require "json"

uri = URI("${HOST}/api/v1/tokens")
req = Net::HTTP::Post.new(uri, "Authorization" => "Bearer #{session_jwt}", "Content-Type" => "application/json")
req.body = {
  name: "Production", serviceId: gigpulse_id, additionalServiceIds: [devpulse_id],
  allowedOrigins: ["gigpulse.example.com", "devpulse.example.com"]
}.to_json
res = Net::HTTP.start(uri.host, uri.port, use_ssl: true) { |http| http.request(req) }
¦¦¦

With the SDK, use the management client. These calls authenticate with a **user session JWT** (not an API key), so you pass it as ¦sessionToken¦:

¦¦¦typescript
import { createManagementClient } from "@shelbyb/daywalker-sdk";

const mgmt = createManagementClient({
  authUrl: "${HOST}",
  sessionToken: () => getSessionJwt(), // string, or a function called per request
});

const created = await mgmt.createToken({
  name: "Production",
  serviceId: gigpulseId,
  additionalServiceIds: [devpulseId],
  allowedOrigins: ["gigpulse.example.com", "devpulse.example.com"],
  expiresAt: new Date(Date.now() + 30 * 864e5),
});

await mgmt.updateToken(created.id, { additionalServiceIds: [devpulseId] });
await mgmt.listTokens();
await mgmt.getToken(created.id);
await mgmt.connectToken(created.id);
await mgmt.revokeToken(created.id);
¦¦¦

Usage logs, with paging:

¦¦¦typescript
// All tokens; the result may be an array or { logs, nextCursor }
const page = await mgmt.listTokenLogs({ limit: 50 });
const logs = Array.isArray(page) ? page : page.logs;
const next = Array.isArray(page) ? null : page.nextCursor;
if (next) await mgmt.listTokenLogs({ limit: 50, cursor: next });

// One token
await mgmt.getTokenLogs(created.id, { limit: 50 });
¦¦¦

Management calls that fail throw ¦DaywalkerManagementError¦, which carries the HTTP ¦status¦ and the API error ¦code¦:

¦¦¦typescript
import { DaywalkerManagementError } from "@shelbyb/daywalker-sdk";

try {
  await mgmt.revokeToken(created.id);
} catch (err) {
  if (err instanceof DaywalkerManagementError) console.error(err.status, err.code);
  else throw err;
}
¦¦¦

Use the plain Node.js tab if you would rather not use the SDK.

¦PATCH /api/v1/tokens/:id¦ with ¦additionalServiceIds¦ replaces the list; omit it to leave it alone. You can only add services you are entitled to.

# Connect each app

Each domain registers its own key with the same API key, using the ¦daywalker¦ CLI that ships inside the [¦@shelbyb/daywalker-sdk¦](https://www.npmjs.com/package/@shelbyb/daywalker-sdk) package (install it first with ¦npm install @shelbyb/daywalker-sdk¦):

¦¦¦bash
DAYWALKER_API_KEY=srv_live_… npx daywalker init --domain gigpulse.example.com
DAYWALKER_API_KEY=srv_live_… npx daywalker init --domain devpulse.example.com
¦¦¦

With the SDK, every app uses the same ¦DAYWALKER_API_KEY¦ and no service is named in code:

¦¦¦typescript
import { daywalker } from "@shelbyb/daywalker-sdk";

const client = daywalker(); // same API key in every app; each app has its own domain and signing key
const result = await client.validateToken({ token: incomingUserToken });
if (result.valid) console.log(result.services); // ["gigpulse", "devpulse"]
¦¦¦

# Reading the services

The access token from the [client credentials flow](/docs/client-credentials) lists every usable service in ¦services¦ (identical to ¦aud¦). Send ¦"scope": "devpulse"¦ to narrow it; a slug the token doesn't cover is refused with ¦403 invalid_scope¦.

With the SDK:

¦¦¦typescript
const tokens = await client.getTokens();
tokens.services; // ["gigpulse", "devpulse"] (also the JWT's services and aud claims)

// Least privilege: 403 SERVICE_NOT_GRANTED for a service the key doesn't cover
await client.getTokens({ scope: ["devpulse"], expiresIn: 600 });
¦¦¦

Only services usable right now are listed: not inactive, archived or ¦DRAFT¦, not ¦TESTING¦ (unless the owner is an admin), and still entitled. When validating, Daywalker serves the first service that both the user's token and the caller's access token cover, or answers ¦403 SERVICE_NOT_GRANTED¦.
`),
  },
  {
    slug: "client-credentials",
    title: "Client credentials",
    description: "Authenticate your service once and get a short-lived DPoP-bound access token plus a rotating refresh token.",
    group: "Authentication",
    apiTag: "Authentication",
    body: md(`
# Flow

Your service authenticates with its API key and registered Ed25519 signing key, and receives a short-lived JWT **access token** (15 minutes) and a single-use **refresh token** (up to 30 days).

¦¦¦
client -- signed POST /api/v1/oauth/token (client_credentials) + DPoP proof --> Daywalker
       <-- access_token + refresh_token --
client -- POST /api/v1/tokens/validate  Authorization: DPoP <access_token> + DPoP proof --> Daywalker
client -- POST /api/v1/oauth/token (refresh_token) --> new access_token + new refresh_token
¦¦¦

# 1. Get tokens

Sign the request per [RFC 9421](/docs/request-signing) with ¦Authorization: Bearer <DAYWALKER_API_KEY>¦ and add a [DPoP proof](/docs/client-credentials#sender-constrained-tokens-dpop):

¦¦¦bash curl
curl -X POST ${HOST}/api/v1/oauth/token <signed headers> -H "DPoP: $DPOP_PROOF" \\
  -d '{"grant_type":"client_credentials"}'
¦¦¦

¦¦¦javascript Node.js
// signedHeaders: Authorization, Content-Digest, Signature-Input, Signature (RFC 9421); dpopProof: DPoP JWT
const res = await fetch("${HOST}/api/v1/oauth/token", {
  method: "POST",
  headers: { ...signedHeaders, "Content-Type": "application/json", DPoP: dpopProof },
  body: JSON.stringify({ grant_type: "client_credentials" }),
});
const tokens = await res.json();
¦¦¦

¦¦¦typescript Node.js SDK
import { Daywalker } from "@shelbyb/daywalker-sdk";

const client = new Daywalker({
  apiKey: process.env.DAYWALKER_API_KEY, // used only at the token endpoint
  signingKey: process.env.DAYWALKER_SIGNING_KEY, // signs the grant (RFC 9421)
});

const tokens = await client.getTokens({ scope: ["gigpulse"], expiresIn: 600 });
console.log(tokens.services);
¦¦¦

¦¦¦python Python
# signed_headers: Authorization, Content-Digest, Signature-Input, Signature (see Request signing)
res = requests.post(
    "${HOST}/api/v1/oauth/token",
    headers={**signed_headers, "DPoP": dpop_proof},
    data=body,  # the exact bytes you signed: {"grant_type":"client_credentials"}
)
tokens = res.json()
¦¦¦

¦¦¦go Go
// signedHeaders: Authorization, Content-Digest, Signature-Input, Signature (see Request signing)
body := []byte(¦{"grant_type":"client_credentials"}¦)
req, _ := http.NewRequest("POST", "${HOST}/api/v1/oauth/token", bytes.NewReader(body))
for k, v := range signedHeaders {
	req.Header.Set(k, v)
}
req.Header.Set("Content-Type", "application/json")
req.Header.Set("DPoP", dpopProof)
res, err := http.DefaultClient.Do(req)
¦¦¦

¦¦¦ruby Ruby
# signed_headers: Authorization, Content-Digest, Signature-Input, Signature (see Request signing)
uri = URI("${HOST}/api/v1/oauth/token")
req = Net::HTTP::Post.new(uri, signed_headers.merge("Content-Type" => "application/json", "DPoP" => dpop_proof))
req.body = '{"grant_type":"client_credentials"}'
res = Net::HTTP.start(uri.host, uri.port, use_ssl: true) { |http| http.request(req) }
¦¦¦

Optional body fields: ¦scope¦ (a subset of your services) and ¦expires_in¦ (300 to 900 seconds). With the SDK the grant, DPoP key and proofs are handled for you; the other tabs need your own RFC 9421 signature and DPoP proof.

To sign the grant request yourself with the SDK's public ¦signRequest¦ helper (SDK 0.18.2, see ¦examples/auth-signed-oauth-token.ts¦):

¦¦¦typescript
import { signRequest } from "@shelbyb/daywalker-sdk";

const url = new URL("/api/v1/oauth/token", "${HOST}");
const body = JSON.stringify({ grant_type: "client_credentials" });
const signed = await signRequest({
  method: "POST",
  path: url.pathname,
  authority: url.host,
  body,
  key: signingKey, // base64 PKCS#8 Ed25519 key
  keyid: keyId,
});
const res = await fetch(url, {
  method: "POST",
  headers: { "Content-Type": "application/json", Authorization: ¦Bearer ¡{apiKey}¦, ...signed },
  body,
});
¦¦¦

¦¦¦json
{
  "access_token": "eyJhbGciOiJFZERTQSI…",
  "token_type": "DPoP",
  "expires_in": 900,
  "refresh_token": "eyJhbGciOiJFZERTQSI…",
  "refresh_expires_in": 2592000,
  "scope": "gigpulse devpulse",
  "services": ["gigpulse", "devpulse"],
  "jwks_uri": "${HOST}/.well-known/jwks.json"
}
¦¦¦

# 2. Refresh

No signature needed, only the refresh token and a DPoP proof from the **same key**. With the SDK, ¦client.accessToken()¦ refreshes automatically (and re-authenticates when the session ended), or call ¦client.refreshTokens()¦ yourself. The other tabs build the DPoP proof yourself.

¦¦¦typescript
const accessToken = await client.accessToken(); // always fresh; refreshes are serialized
const rotated = await client.refreshTokens(); // new access token + new refresh token
¦¦¦

¦¦¦bash curl
curl -X POST ${HOST}/api/v1/oauth/token -H "Content-Type: application/json" -H "DPoP: $DPOP_PROOF" \\
  -d '{"grant_type":"refresh_token","refresh_token":"eyJ…"}'
¦¦¦

¦¦¦javascript Node.js
// dpopProof: a fresh proof JWT (htm POST, htu = this URL) signed with the same key as the grant
const res = await fetch("${HOST}/api/v1/oauth/token", {
  method: "POST",
  headers: { "Content-Type": "application/json", DPoP: dpopProof },
  body: JSON.stringify({ grant_type: "refresh_token", refresh_token: refreshToken }),
});
const tokens = await res.json();
¦¦¦

¦¦¦typescript Node.js SDK
const accessToken = await client.accessToken(); // always fresh; refreshes are serialized
const rotated = await client.refreshTokens(); // new access token + new refresh token
¦¦¦

¦¦¦python Python
res = requests.post(
    "${HOST}/api/v1/oauth/token",
    headers={"DPoP": dpop_proof},
    json={"grant_type": "refresh_token", "refresh_token": refresh_token},
)
tokens = res.json()
¦¦¦

¦¦¦go Go
body, _ := json.Marshal(map[string]string{"grant_type": "refresh_token", "refresh_token": refreshToken})
req, _ := http.NewRequest("POST", "${HOST}/api/v1/oauth/token", bytes.NewReader(body))
req.Header.Set("Content-Type", "application/json")
req.Header.Set("DPoP", dpopProof)
res, err := http.DefaultClient.Do(req)
¦¦¦

¦¦¦ruby Ruby
uri = URI("${HOST}/api/v1/oauth/token")
req = Net::HTTP::Post.new(uri, "Content-Type" => "application/json", "DPoP" => dpop_proof)
req.body = { grant_type: "refresh_token", refresh_token: refresh_token }.to_json
res = Net::HTTP.start(uri.host, uri.port, use_ssl: true) { |http| http.request(req) }
¦¦¦

Refresh tokens rotate and are single use. Re-sending an old one is treated as theft: the whole session is revoked and you must authenticate again. Refresh one request at a time per client.

# 3. Use the access token

With the SDK, ¦client.validateToken()¦ sends ¦Authorization: DPoP <access_token>¦ plus a fresh proof for you. Without it, send ¦Authorization: DPoP <access_token>¦ plus a fresh DPoP proof on [validate](/docs/validating-tokens), or verify the JWT locally against the [JWKS](/.well-known/jwks.json) (¦typ: at+jwt¦). An expired token returns ¦401 ACCESS_TOKEN_EXPIRED¦: refresh and retry.

# Sender-constrained tokens (DPoP)

Every token is bound to a key only your client holds (RFC 9449). The proof is a JWT with header ¦typ: dpop+jwt¦, ¦alg¦ ¦EdDSA¦ or ¦ES256¦, your **public** key as ¦jwk¦, and claims ¦htm¦, ¦htu¦, ¦iat¦, a unique ¦jti¦ and, on validate calls, ¦ath¦ (base64url SHA-256 of the access token).

- DPoP is **mandatory**: missing or mismatched proofs get ¦DPOP_REQUIRED¦ / ¦INVALID_DPOP_PROOF¦.
- Proofs are valid for 60 seconds and once only (¦DPOP_REPLAY¦).
- Never put a private key in ¦jwk¦.

The SDK generates the DPoP key in memory and attaches a fresh proof (with ¦ath¦) to every call; there is nothing to implement. Outbound calls to other services can use it too:

¦¦¦typescript
const res = await client.fetch("https://api.example.com/data"); // adds Authorization: DPoP + proof
¦¦¦

To call an endpoint directly, build the proof yourself with the exported helpers:

¦¦¦typescript
import { generateDpopKey, createDpopProof } from "@shelbyb/daywalker-sdk";

const key = await generateDpopKey(); // keep it: the token is bound to this key
const proof = await createDpopProof(key, { method: "POST", url: "${HOST}/api/v1/tokens/validate", accessToken });
// DPoP: <proof>, Authorization: DPoP <accessToken>
¦¦¦

# Verify the access token locally

Your own service can check an access token without calling Daywalker. ¦verifyAccessToken¦ enforces EdDSA only, ¦typ: at+jwt¦, the ¦aud¦ and the expiry, and returns typed ¦services¦ and ¦serviceLimits¦:

¦¦¦typescript
import { daywalker, verifyAccessToken } from "@shelbyb/daywalker-sdk";

const result = await verifyAccessToken({
  token: accessToken,
  serviceSlug: "my-service",
  jwks: await daywalker().fetchJwks(), // from /.well-known/jwks.json
});
if (result.valid) console.log(result.services, result.serviceLimits);
¦¦¦

A DPoP-bound token (¦cnf.jkt¦) still needs its proof checked separately.

If you already have decoded claims, the typed readers are exported too:

¦¦¦typescript
import { accessTokenServices, accessTokenServiceLimits, accessTokenUser } from "@shelbyb/daywalker-sdk";

const services = accessTokenServices(claims);        // string[]
const limits = accessTokenServiceLimits(claims);     // Record<string, ServiceLimit>
const user = accessTokenUser(claims);                // user info or null
¦¦¦

# Config bundles

A service can fetch its sealed configuration bundle (¦POST /api/v1/services/:slug/bundle¦). The SDK fetches and opens it for you, or you can unseal one yourself with the derived ¦licenseKey¦:

¦¦¦typescript
import { daywalker, unsealBundle } from "@shelbyb/daywalker-sdk";

const bundle = await daywalker().fetchBundle({ serviceSlug: "my-service" });
// or, with a sealed body { iv, tag, ciphertext } you already have:
const opened = await unsealBundle(licenseKey, sealed, "my-service");
¦¦¦

# Token endpoint errors

| Error | Meaning |
|---|---|
| ¦invalid_request¦ | Body isn't JSON or form, or ¦expires_in¦ isn't a number |
| ¦unsupported_grant_type¦ | Not ¦client_credentials¦ or ¦refresh_token¦ |
| ¦invalid_client¦ (401) | Missing or invalid signature or API key |
| ¦invalid_grant¦ (400) | Refresh token invalid, expired, reused or revoked |
| ¦invalid_scope¦ (400 / 403) | Malformed scope, or a service the credentials can't use |
| ¦access_denied¦ (403) | Allowlist mismatch, or none of the services are active |
`),
  },
  {
    slug: "request-signing",
    title: "Request signing (RFC 9421)",
    description: "Register an Ed25519 key and sign requests to prove the domain you call from.",
    group: "Authentication",
    apiTag: "Authentication",
    body: md(`
# With the SDK

¦npx daywalker init --domain myservice.example.com¦ (the CLI built into [¦@shelbyb/daywalker-sdk¦](https://www.npmjs.com/package/@shelbyb/daywalker-sdk), install with ¦npm install @shelbyb/daywalker-sdk¦) generates a key pair, registers the public key and sets ¦DAYWALKER_DOMAIN¦ and ¦DAYWALKER_SIGNING_KEY¦. The SDK then signs every call for you.

¦¦¦typescript
import { Daywalker } from "@shelbyb/daywalker-sdk";
import { fileKeyStore } from "@shelbyb/daywalker-sdk/keystore/file";

// Or skip init: the key is generated, registered and saved on first use
const client = new Daywalker({
  apiKey: process.env.DAYWALKER_API_KEY,
  keyStore: fileKeyStore(), // .daywalker/signing-key.json
});
await client.validateToken({ token: incomingUserToken }); // signed automatically
¦¦¦

Other SDK commands: ¦npx daywalker keys¦ lists registered keys and ¦npx daywalker revoke <keyId>¦ revokes one.

# Manually

**1. Generate a key pair:** ¦npm run signing-key:generate -- api.myapp.com¦

**2. Register the public JWK:**

¦¦¦bash curl
curl -X POST ${HOST}/api/v1/keys/register \\
  -H "Authorization: Bearer $DAYWALKER_API_KEY" -H "Content-Type: application/json" \\
  -d '{"keyId":"key_ed25519_2026_10","domain":"api.myapp.com","publicKey":{"kty":"OKP","crv":"Ed25519","x":"…"}}'
¦¦¦

¦¦¦javascript Node.js
const res = await fetch("${HOST}/api/v1/keys/register", {
  method: "POST",
  headers: { Authorization: ¦Bearer ¡{process.env.DAYWALKER_API_KEY}¦, "Content-Type": "application/json" },
  body: JSON.stringify({
    keyId: "key_ed25519_2026_10",
    domain: "api.myapp.com",
    publicKey: { kty: "OKP", crv: "Ed25519", x: publicKeyX },
  }),
});
¦¦¦

¦¦¦typescript Node.js SDK
// No manual call: the keyStore generates the key and registers it on first use
// (or run: npx daywalker init --domain api.myapp.com)
const client = new Daywalker({ apiKey: process.env.DAYWALKER_API_KEY, keyStore: fileKeyStore() });
¦¦¦

¦¦¦python Python
res = requests.post(
    "${HOST}/api/v1/keys/register",
    headers={"Authorization": f"Bearer {os.environ['DAYWALKER_API_KEY']}"},
    json={
        "keyId": "key_ed25519_2026_10",
        "domain": "api.myapp.com",
        "publicKey": {"kty": "OKP", "crv": "Ed25519", "x": public_key_x},
    },
)
¦¦¦

¦¦¦go Go
body, _ := json.Marshal(map[string]any{
	"keyId":     "key_ed25519_2026_10",
	"domain":    "api.myapp.com",
	"publicKey": map[string]string{"kty": "OKP", "crv": "Ed25519", "x": publicKeyX},
})
req, _ := http.NewRequest("POST", "${HOST}/api/v1/keys/register", bytes.NewReader(body))
req.Header.Set("Authorization", "Bearer "+os.Getenv("DAYWALKER_API_KEY"))
req.Header.Set("Content-Type", "application/json")
res, err := http.DefaultClient.Do(req)
¦¦¦

¦¦¦ruby Ruby
uri = URI("${HOST}/api/v1/keys/register")
req = Net::HTTP::Post.new(uri, "Authorization" => "Bearer #{ENV["DAYWALKER_API_KEY"]}", "Content-Type" => "application/json")
req.body = { keyId: "key_ed25519_2026_10", domain: "api.myapp.com",
             publicKey: { kty: "OKP", crv: "Ed25519", x: public_key_x } }.to_json
res = Net::HTTP.start(uri.host, uri.port, use_ssl: true) { |http| http.request(req) }
¦¦¦

The management client has the same key operations if you already use it: ¦mgmt.registerKey(body)¦, ¦mgmt.listKeys()¦ and ¦mgmt.revokeKey(keyId)¦.

¦init¦ or a ¦keyStore¦ performs steps 1 and 2 for you, and ¦validateToken()¦ performs step 3. If you want to do the steps yourself from code, the SDK exports library calls for each one:

¦¦¦typescript
import {
  registerPublicKey, listSigningKeys, revokeSigningKey, signRequest,
} from "@shelbyb/daywalker-sdk";

// 1. Register a public key (needs your API key)
await registerPublicKey({ apiKey: process.env.DAYWALKER_API_KEY!, domain: "myservice.example.com", publicJwk });

// Manage keys
const { keys } = await listSigningKeys({ apiKey: process.env.DAYWALKER_API_KEY!, domain: "myservice.example.com" });
await revokeSigningKey({ apiKey: process.env.DAYWALKER_API_KEY!, keyId: keys![0].kid });

// 3. Sign any request (not just validate), e.g. a custom call
const body = JSON.stringify({ token });
const headers = await signRequest({
  method: "POST",
  path: "/api/v1/tokens/validate",
  authority: "auth.daywalker.dev",
  body,
  key: process.env.DAYWALKER_SIGNING_KEY!,
});
// headers: Content-Digest, Signature-Input, Signature
¦¦¦

**3. Send signed requests:**

¦¦¦http
POST /api/v1/tokens/validate HTTP/1.1
Host: auth.daywalker.dev
Authorization: Bearer <DAYWALKER_API_KEY>
Content-Type: application/json
Content-Digest: sha-256=:<base64-sha256-of-exact-body>:
Signature-Input: sig1=("@method" "@path" "@authority" "content-digest");created=<unix-seconds>;keyid="key_ed25519_2026_10";alg="ed25519"
Signature: sig1=:<base64-ed25519-signature>:

{"token":"srv_live_user_token_..."}
¦¦¦

# Enforced checks

- ¦created¦ must be within 300 seconds of the server clock.
- Each signature is single use for 5 minutes (¦REPLAY_DETECTED¦).
- ¦Content-Digest¦ must match the body (¦DIGEST_MISMATCH¦).
- Public keys come from Daywalker's own store; no outbound calls are made to your domain.

Browsers can't sign because the private key would be exposed. Have your backend add the token and call validate server-side.
`),
  },
  {
    slug: "troubleshooting",
    title: "Troubleshooting",
    description: "What each validation error means and how to fix it.",
    group: "Operations",
    apiTag: "Token Validation",
    body: md(`
# Common messages

| Message or code | Meaning and fix |
|---|---|
| ¦Caller IP '…' is not allowed … didn't identify its domain¦ | The allowlist has domain entries but the request sent no signature or hostname. Sign requests or add the caller's IP. |
| ¦Caller '<host>' (IP '…') is not allowed …¦ | The hostname's DNS doesn't point at the connecting IP (typical behind a CDN). Sign requests for that domain. |
| ¦Signed domain '<domain>' is not on this API token's allowlist¦ | The signature is valid but the domain isn't listed. Add it or a wildcard. |
| ¦INVALID_SIGNATURE¦ (unknown key) | The ¦keyid¦ isn't registered or was revoked. Run ¦npx daywalker init¦. |
| ¦INVALID_SIGNATURE¦ | The body differs from what was signed, the path or domain is wrong, or the keys don't match. |
| ¦created¦ outside 300 seconds | Your clock is off. Sync it with NTP. |
| ¦REPLAY_DETECTED¦ | A signature was reused. Sign every request fresh. |
| ¦DPOP_REQUIRED¦ / ¦INVALID_DPOP_PROOF¦ | A DPoP access token needs a fresh proof from the same key on every call. |
| ¦ACCESS_TOKEN_EXPIRED¦ | Refresh the access token and retry. |
| ¦SERVICE_NOT_GRANTED¦ | The token and your credentials share no service. |

# Checking your service credentials

With the SDK, ¦validateServiceCredentials()¦ checks whether your service can still get a token (a revoked API key, unregistered signing key or allowlist mismatch show up here). If the grant fails, ¦validateToken()¦ returns ¦503 SERVICE_UNAVAILABLE¦ rather than a ¦401¦ for the caller's token.

¦¦¦typescript
const health = await client.validateServiceCredentials();
¦¦¦

# Getting a 401 from validate

The endpoint is public, so a ¦401¦ is a validation result, not a missing login. Read ¦error¦ in the response body: ¦INVALID_TOKEN¦, ¦REVOKED¦ and ¦EXPIRED¦ concern the user's token; ¦ACCESS_TOKEN_EXPIRED¦, ¦INVALID_ACCESS_TOKEN¦, ¦INVALID_SIGNATURE¦ and ¦DPOP_*¦ concern the caller credentials you sent.

# Next.js in a container

If a caller signs for the wrong domain it is often deriving its origin from ¦request.nextUrl.origin¦, the internal bind address, not the public hostname. Set the signing domain explicitly.

# More help

The full diagnostic guide is in the repository's TROUBLESHOOTING.md. Every endpoint and error body is in the [API reference](/docs/api).
`),
  },
];

export const getDocPage = (slug: string) => DOC_PAGES.find((p) => p.slug === slug);

export function docNavigation(): { group: DocGroup; pages: DocPage[] }[] {
  return DOC_GROUPS.map((group) => ({ group, pages: DOC_PAGES.filter((p) => p.group === group) })).filter(
    (g) => g.pages.length > 0,
  );
}

export function docNeighbors(slug: string): { prev?: DocPage; next?: DocPage } {
  const ordered = docNavigation().flatMap((g) => g.pages);
  const i = ordered.findIndex((p) => p.slug === slug);
  return i < 0 ? {} : { prev: ordered[i - 1], next: ordered[i + 1] };
}

export const docSections = (page: DocPage) => markdownSections(page.body);
