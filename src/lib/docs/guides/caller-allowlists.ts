import { HOST, md, type DocPage } from "../types";

export const callerAllowlists: DocPage = {
  slug: "caller-allowlists",
  title: "Caller allowlists",
  description: "Restrict an API token to known IPs, ranges and domains, and prove a domain is really yours.",
  group: "Token validation",
  apiTag: "Token Management",
  body: md(`
# What an allowlist does

Every API token carries an ¦allowedOrigins¦ list: the callers that are permitted to use it. If a token leaks, the list is what stops the thief from using it from somewhere else.

An **empty list allows every caller**. The moment you add one entry the token is restricted, and any caller that doesn't match a single entry is refused with ¦403 DOMAIN_MISMATCH¦.

The check is applied in two places:

- ¦POST /api/v1/tokens/validate¦, before the service and rate-limit checks.
- ¦POST /api/v1/oauth/token¦, on every client-credentials grant **and** every refresh, so a restricted token can't even obtain an access token from the wrong place.

Allowlists are only ever satisfied by things a caller can't choose for itself: the network address its connection comes from, or a domain it can cryptographically prove it owns. Headers like ¦Origin¦, ¦Referer¦, ¦X-Forwarded-Host¦ and ¦X-Caller-Origin¦ are set by the caller, so on their own they count for nothing.

# Entry kinds

| Kind | Example | Matched against |
|---|---|---|
| IP address | ¦203.0.113.7¦, ¦2001:db8::1¦ | The connecting IP is exactly that address |
| CIDR range | ¦198.51.100.0/24¦, ¦2001:db8::/32¦ | The connecting IP falls inside the range |
| Domain | ¦api.myapp.com¦ | A hostname proven to be the caller's, or a domain that itself resolves to the connecting IP |
| Wildcard domain | ¦*.myapp.com¦ | A proven hostname ending in ¦.myapp.com¦ |
| Any | ¦*¦ | Every caller, always |

Entries are normalised when you save them. A scheme, port or path is stripped, so ¦https://api.myapp.com:443/v1¦ is stored as ¦api.myapp.com¦; hostnames are lowercased, a trailing dot is removed, and an IPv4-mapped IPv6 address such as ¦::ffff:203.0.113.7¦ is stored as plain ¦203.0.113.7¦. Duplicates are dropped and a list may hold **at most 100 entries**.

Anything that is not an IP, a CIDR range, a domain or a wildcard domain is rejected at save time with ¦400¦ and a message naming the bad entry. A wildcard needs a registrable-looking suffix with at least one dot, so ¦*.myapp.com¦ is accepted and ¦*.com¦ is not.

> A single ¦*¦ entry behaves exactly like an empty list, but says out loud that you meant it.

# How matching works

The checks run in this order, and the first match wins:

1. **The catch-all** — if any entry is ¦*¦, the caller is allowed and nothing else is looked at.
2. **IP and CIDR entries** — compared with the connecting IP reported by the edge. A CIDR entry is only considered when its address family matches the caller's (an IPv4 caller never matches an IPv6 range).
3. **A domain proven by signature** — the domain your credentials prove is matched against the domain and wildcard entries. This works wherever you are hosted.
4. **A claimed hostname confirmed by DNS** — a hostname from ¦Origin¦, ¦Referer¦ or ¦X-Caller-Origin¦ that matches an entry is accepted only if its ¦A¦/¦AAAA¦ records include the connecting IP. At most three claimed hostnames are checked.
5. **An allowlisted domain that resolves to you** — with no hostname claimed at all, up to 20 domain entries are resolved, and the caller is allowed if one of them points at the connecting IP. Wildcard entries can't be resolved this way: there is nothing to look up.

Entries that fail to parse never match, so a typo silently narrows the list rather than widening it.

Two deliberate restrictions are worth knowing:

- **IP and CIDR entries are only ever compared with the connecting IP**, never with the other addresses a claimed hostname resolves to. Otherwise anyone could publish DNS for their own domain listing your allowlisted IP next to theirs.
- **¦X-Forwarded-Host¦ is ignored entirely.** Proxies set it to **our** hostname, so it says nothing about the caller.

The connecting IP itself comes from a header that only our edge can set (¦do-connecting-ip¦ on DigitalOcean, ¦cf-connecting-ip¦ on Cloudflare), or from the proxy-appended hop of ¦X-Forwarded-For¦. If neither is available the IP is treated as unknown: IP, CIDR and DNS matching are all skipped, and only a signature-proven domain can satisfy the list.

# Proving you own a domain

A hostname in a header is a claim, not a proof. There are three ways to turn it into one, in descending order of reliability.

| Method | How it proves the domain | Works behind a CDN |
|---|---|---|
| Signed request (RFC 9421) | The request is signed with an Ed25519 key registered for that domain | Yes |
| DPoP access token | The grant was issued to that domain's registered key and is bound to it | Yes |
| DNS | The claimed hostname's ¦A¦/¦AAAA¦ records contain the connecting IP | No |

The first two are the same mechanism from the allowlist's point of view: both end in a key registered for your domain through ¦POST /api/v1/keys/register¦, and both hand the check a domain the caller cannot have made up. Use them.

¦¦¦bash curl
# One-time: publish your signing key for the domain
npx daywalker init --domain api.myapp.com

# Every later request is signed (or carries a DPoP token) for that domain
npx daywalker check
¦¦¦

¦¦¦typescript Node.js SDK
import { daywalker } from "@shelbyb/daywalker-sdk";

// Reads DAYWALKER_DOMAIN and DAYWALKER_SIGNING_KEY, signs and refreshes for you
const result = await daywalker().validateToken({ token: incomingUserToken });
¦¦¦

See [Request signing](/docs/request-signing) for the signature format and [Client credentials](/docs/client-credentials) for the access-token flow.

# Why DNS proof fails behind a CDN

DNS proof asks a simple question: does the hostname you claim resolve to the IP you are calling from? That holds only when your outbound address is the same address your domain publishes. In practice it usually isn't.

- **Behind a CDN or reverse proxy** (Cloudflare, Fastly, a load balancer), ¦myapp.com¦ resolves to the CDN's edge addresses. Your origin server dials out from its own address, which is deliberately absent from DNS.
- **On serverless and PaaS** (Lambda, Cloud Run, App Platform, Vercel), outbound traffic leaves through a shared NAT pool that changes without notice and has nothing to do with your ¦A¦ record.
- **With split horizon or multiple regions**, the records answered to our resolver may not be the ones covering the instance that called.
- **Browsers** send ¦Origin¦ from the user's machine, whose IP is never your domain's.

The symptom is a ¦403¦ reading ¦Caller 'api.myapp.com' (IP '…') is not allowed for this API token¦ even though the hostname is on the list. Nothing is misconfigured on our side: the hostname simply wasn't proven.

The fix is to stop relying on DNS and sign the request, which proves the domain from the key instead of from the network path. If signing really isn't possible, allowlist the caller's egress IP or CIDR range instead — but only where that range is stable and yours.

> DNS answers are cached briefly (about a minute for a hit, fifteen seconds for a miss), so a freshly changed record takes a moment to take effect.

# Managing the list

Set ¦allowedOrigins¦ when you create a token, or update it later:

¦¦¦bash curl
curl -X PATCH ${HOST}/api/v1/tokens/<token-id> \\
  -H "Authorization: Bearer ¡SESSION_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{"allowedOrigins": ["api.myapp.com", "*.myapp.com", "203.0.113.7"]}'
¦¦¦

The list you send **replaces** the stored one. Entries are validated together: if any one of them is malformed the whole update is rejected and nothing changes.

To add a calling service without hand-editing the list, use the connect endpoint. With ¦action: "verify"¦ it reports which signing keys that domain has published and which existing entry already covers it; with ¦action: "connect"¦ it adds the domain as well.

¦¦¦bash curl
curl -X POST ${HOST}/api/v1/tokens/<token-id>/connect \\
  -H "Authorization: Bearer ¡SESSION_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{"domain": "api.myapp.com", "action": "connect"}'
¦¦¦

Two things to expect from it:

- If the domain has no registered signing key yet it answers ¦409¦ with the setup commands, rather than adding an entry that can never be satisfied. Pass ¦force: true¦ to add it anyway.
- If the token's allowlist was empty, connecting a domain **starts** the list with it, so the token stops accepting every caller from that moment on.

# When a caller is refused

A refusal is always ¦403¦ with ¦error: "DOMAIN_MISMATCH"¦, and the message tells you which of the paths above was attempted:

| Message | What happened |
|---|---|
| ¦Signed domain '…' is not on this API token's allowlist¦ | The proof was good, the domain just isn't listed. Add it, or a wildcard that covers it. |
| ¦Caller '…' (IP '…') is not allowed for this API token¦ | A hostname was claimed, but its DNS doesn't point at the connecting IP. Sign the request instead. |
| ¦Caller IP '…' is not allowed for this API token¦ | No hostname was claimed and the IP isn't listed. |
| ¦…The allowlist has domain entries, but the request didn't identify its domain¦ | Only domain entries exist and you sent neither a signature nor an origin. |
| ¦Caller IP could not be verified…¦ | The edge didn't report a usable address, so nothing can be matched. |

The ¦403¦ body also echoes ¦allowedOrigins¦ so you can see what the token actually expects.

A separate ¦DOMAIN_REVOKED¦ error means the domain you proved has been revoked platform-wide; that is not an allowlist problem, and adding entries won't help.

# See also

- [Request signing](/docs/request-signing) — the strongest proof, and the one that survives a CDN.
- [Troubleshooting](/docs/troubleshooting) — every allowlist message with its fix.
- [Error codes](/docs/error-codes) — ¦DOMAIN_MISMATCH¦, ¦DOMAIN_REVOKED¦ and the rest.
`),
};
