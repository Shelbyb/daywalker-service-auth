import { HOST, md, type DocPage } from "../types";

export const multipleServices: DocPage = {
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
};
