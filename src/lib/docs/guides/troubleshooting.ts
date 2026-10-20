import { md, type DocPage } from "../types";

export const troubleshooting: DocPage = {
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
};
