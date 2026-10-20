import { HOST, md, type DocPage } from "../types";

export const requestSigning: DocPage = {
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
};
