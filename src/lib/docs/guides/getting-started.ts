import { HOST, md, type DocPage } from "../types";

export const gettingStarted: DocPage = {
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
};
