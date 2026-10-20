import { HOST, md, type DocPage } from "../types";

export const rateLimits: DocPage = {
  slug: "rate-limits",
  title: "Rate limits",
  description: "Two sliding windows per token and service, where the numbers come from, and every header you get back.",
  group: "Token validation",
  apiTag: "Token Validation",
  body: md(`
# Two sliding windows

Every call to ¦POST /api/v1/tokens/validate¦ is counted against **two** sliding windows at once, keyed by the validated token **and** the service it is being used for:

| Window | Length | Key |
|---|---|---|
| ¦minute¦ | 60 seconds | ¦ratelimit:srv:<service-slug>:tok:<token-id>¦ |
| ¦hour¦ | 3,600 seconds | ¦ratelimit:srv:<service-slug>:tok:<token-id>:hour¦ |

They are sliding, not fixed buckets: each request is stored with its timestamp, and entries older than the window are dropped before counting. Nothing resets on the clock hour, so there is no stampede at the top of the minute.

Both windows are evaluated in one atomic step. A request is recorded in **both** only if **both** have room, so a refused request consumes no capacity at all. That matters when you are over your per-minute limit: retrying in a loop will not burn through the hourly budget as well.

Because the key contains the service slug, a token that covers several services gets its own pair of windows per service. See [Multiple services](/docs/multiple-services).

# Where the numbers come from

Each limit is resolved independently, taking the first value that is set:

1. The **service's own limit** (¦rateLimitPerMinute¦ / ¦rateLimitPerHour¦ on the service the token is being validated for).
2. The **tier of the token's owner** (¦rateLimitPerMinute¦ / ¦rateLimitPerHour¦ on their plan).
3. The defaults: **60 requests per minute** and **1,000 requests per hour**.

A zero or missing value falls through to the next step, so a service with no limit configured inherits the owner's tier, and an owner with no tier gets the defaults. The two windows resolve separately: a service can override the per-minute limit and still inherit the hourly one from the tier.

The limits that apply to your own grant are also returned when you fetch an access token, so you can read them without triggering a validation:

¦¦¦json
{
  "access_token": "…",
  "services": [
    { "slug": "my-service", "limits": { "perMinute": 120, "perHour": 5000 } }
  ]
}
¦¦¦

A ¦null¦ there means the service sets no override and the owner's tier (or the default) applies.

# Response headers

Every ¦200¦ and every ¦429¦ from the validate endpoint carries the full set. Timestamps are Unix seconds; ¦RateLimit-Reset¦ is the one exception and is a number of seconds from now.

| Header | Meaning |
|---|---|
| ¦X-RateLimit-Limit¦ | Per-minute limit in force |
| ¦X-RateLimit-Remaining¦ | Requests left in the current minute window |
| ¦X-RateLimit-Reset¦ | Unix time when the per-minute window frees up a slot |
| ¦RateLimit-Limit¦ | Same as ¦X-RateLimit-Limit¦ |
| ¦RateLimit-Remaining¦ | Same as ¦X-RateLimit-Remaining¦ |
| ¦RateLimit-Reset¦ | **Seconds from now** until the per-minute window frees up a slot |
| ¦X-RateLimit-Hourly-Limit¦ | Per-hour limit in force |
| ¦X-RateLimit-Hourly-Remaining¦ | Requests left in the current hour window |
| ¦X-RateLimit-Hourly-Reset¦ | Unix time when the per-hour window frees up a slot |
| ¦X-Response-Time¦ | How long the validation took, e.g. ¦8ms¦ |
| ¦Retry-After¦ | **Only on ¦429¦**: seconds to wait |
| ¦X-Service-Stage¦ | Only when the service is in testing: ¦testing¦ |

¦reset¦ is not "the end of a fixed window". It is the moment the oldest counted request leaves the window, which is when ¦remaining¦ goes back up by one.

The same numbers are in the JSON body of every response, allowed or not:

¦¦¦json
{
  "valid": true,
  "serviceSlug": "my-service",
  "rateLimit": { "limit": 60, "remaining": 41, "reset": 1791561867 },
  "rateLimitHourly": { "limit": 1000, "remaining": 903, "reset": 1791565407 }
}
¦¦¦

Read the headers on success, not just on failure: that is how you slow down before you are refused.

¦¦¦bash curl
curl -s -D - -o /dev/null -X POST ${HOST}/api/v1/tokens/validate \\
  -H "Content-Type: application/json" \\
  -d '{"token": "srv_live_…"}' | grep -i ratelimit
¦¦¦

¦¦¦javascript Node.js
const res = await fetch("${HOST}/api/v1/tokens/validate", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ token: incomingUserToken }),
});

const remaining = Number(res.headers.get("x-ratelimit-remaining"));
const hourly = Number(res.headers.get("x-ratelimit-hourly-remaining"));
if (remaining < 5 || hourly < 50) console.warn("Close to the limit", { remaining, hourly });
¦¦¦

# When you are refused

A refused validation is ¦429¦ with ¦error: "RATE_LIMITED"¦. The message names every window that was exceeded and the service it applies to:

¦¦¦json
{
  "valid": false,
  "error": "RATE_LIMITED",
  "message": "Rate limit of 60 req/min exceeded for service 'My Service'",
  "retryAfter": 12,
  "rateLimit": { "limit": 60, "remaining": 0, "reset": 1791561879 },
  "rateLimitHourly": { "limit": 1000, "remaining": 418, "reset": 1791565407 }
}
¦¦¦

If both windows are full at once the message reads ¦Rate limit of 60 req/min and 1000 req/hour exceeded…¦.

¦retryAfter¦ (and the ¦Retry-After¦ header, which carries the same number) is the wait until **every** exceeded window has room again, so honouring it is enough: you never need to work out the longer of the two yourself. It is at least ¦1¦ second, and falls back to ¦60¦ if it cannot be computed.

> Back off, don't spin. Refused requests are not counted, so a retry storm won't make things worse, but it won't make them better either: nothing frees up before ¦Retry-After¦.

¦¦¦javascript Node.js
async function validate(token) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch("${HOST}/api/v1/tokens/validate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
    });
    if (res.status !== 429) return res.json();
    const wait = Number(res.headers.get("retry-after") ?? 60);
    await new Promise((r) => setTimeout(r, wait * 1000));
  }
  throw new Error("Still rate limited after 3 attempts");
}
¦¦¦

Rate limiting is the **last** check the validate endpoint runs, so a ¦429¦ means the token itself was fine. The full order is in [Validating tokens](/docs/validating-tokens).

# Keeping under the limit

- **Cache validation results.** Most callers validate the same user token repeatedly within seconds. One validation per token per minute is usually enough, and it is the single biggest saving available.
- **Watch ¦remaining¦, not just ¦429¦.** Both windows are in every response; start shedding load when the hourly figure gets thin.
- **Spread work out.** A sliding window punishes bursts exactly as hard as sustained load, because the burst stays in the window for a full minute.
- **Split noisy workloads across tokens.** The window key covers one token on one service, so a separate token for a batch job keeps it out of your interactive traffic's budget.
- **Raise the limit instead.** Per-service limits and tiers are configured on the service and the owner's plan: see [Billing and entitlements](/docs/billing-and-entitlements).

# Other rate-limited endpoints

The validate endpoint is the only one with the dual-window scheme. Several account endpoints use a single sliding window to make abuse expensive, and reply with ¦429¦ plus ¦Retry-After¦ when it is full:

| Endpoint | Window | Counted per |
|---|---|---|
| ¦POST /api/v1/auth/login¦ | 20 per 15 minutes, and 10 per 15 minutes | IP, and email address |
| ¦POST /api/v1/auth/login/mfa¦ | 5 per 5 minutes | User |
| MFA SMS sends | 3 per 10 minutes | User |
| ¦POST /api/v1/auth/mfa¦ (manage) | 10 per 15 minutes | User |
| ¦POST /api/v1/tokens/{id}/connect¦ | 20 per minute | User |

Password reset, signup and email verification are limited the same way. These windows are separate from your token's validation budget: hitting one never affects the other.

# When Valkey is unavailable

Counting normally happens in Valkey, in a single atomic script, so every instance of the service sees the same totals.

If Valkey is disconnected, or a call to it fails, the limiter logs a warning and falls back to an **in-memory** sliding window with identical semantics: same windows, same atomic "both or neither" rule, same headers and the same ¦429¦ body. Entries older than an hour are swept out once a minute.

The one difference is scope. In-memory counters are **per process**: with several instances running, each enforces the limit on the traffic it happens to receive, so the effective ceiling across the fleet is higher while the fallback is active. It fails open rather than locking everyone out, and counts restart from zero on deploy or restart.

You can tell which mode you are in only indirectly: during a fallback ¦remaining¦ can jump around between requests as your calls land on different instances.

# See also

- [Validating tokens](/docs/validating-tokens) for the complete check order and response shape.
- [Error codes](/docs/error-codes) for ¦RATE_LIMITED¦ alongside every other ¦error¦ value.
- [Troubleshooting](/docs/troubleshooting) if the ¦429¦ is not the one you expect.
`),
};
