import { HOST, md, type DocPage } from "../types";

export const clientCredentials: DocPage = {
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
};
