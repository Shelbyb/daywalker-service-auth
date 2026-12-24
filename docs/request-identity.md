# How the platform knows which host and API a request is for

Status: `verifyRequestOrigin` is implemented in `src/lib/request-origin.ts` and unit-tested. It is wired into origin logging (`src/lib/origin-events.ts`) and does not yet enforce anything.

## The question

A request reaches the platform in three different ways, and each needs a clear answer:

1. **Hosted pages.** A buyer opens `<slug>.daywalker.host` or a customer's own domain. The host decides which application's storefront to show.
2. **Platform API.** A caller hits `auth.daywalker.dev/api/v1/...`. The host is fixed; the route is the API.
3. **Application identity.** Which application (and which account) is the caller acting for? This must come from a verified credential, never from a header.

## Answers, by source

| Question | Trusted source | Not trusted |
| --- | --- | --- |
| Which host did the viewer ask for? | `Host` header, forwarded by CloudFront with the `AllViewer` origin request policy | `X-Forwarded-Host` (see below) |
| Which API route? | Path, matched by Next.js routing | Anything a client sets to change routing |
| Which application? | Verified JWT or client credential (`getAuthUser`, Ed25519/DPoP) | Host, path segments, or any header |
| Which client IP? | `CloudFront-Viewer-Address` or the IP CloudFront appends to `X-Forwarded-For`, through the trusted-hop logic in `src/lib/env.ts` | The leftmost `X-Forwarded-For` entry |
| Did the request really come through our edge? | Secret custom header from CloudFront, checked by an ALB listener rule, plus the CloudFront managed prefix list on the ALB security group | Presence of a `Host` header alone |

## What the AWS documentation says

- **Host forwarding.** For an HTTPS custom origin such as an ALB, CloudFront must forward the viewer `Host` with an origin request policy. The docs say: "You must configure CloudFront to forward the `Host` header to the origin with the origin request policy. You can use the AllViewer managed origin request policy." ([restrict access to load balancers](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/restrict-access-to-load-balancer.html))
- **AllViewer vs AllViewerExceptHostHeader.** `AllViewerExceptHostHeader` removes the viewer `Host` and CloudFront writes the origin's own DNS name. That is wrong for hosted pages, where the origin must see the customer host. ([managed origin request policies](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/using-managed-origin-request-policies.html))
- **ALB forwarded headers.** ALB documents `X-Forwarded-For`, `X-Forwarded-Proto` and `X-Forwarded-Port`. It does not document `X-Forwarded-Host`. Code must not depend on it. ([ALB X-Forwarded headers](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/x-forwarded-headers.html))
- **Origin lockdown.** Use a random custom header name and value set in CloudFront, treated as a credential, and rotated. The ALB listener forwards only when the header matches, and the default rule returns 403. Optionally limit the ALB security group to the CloudFront managed prefix list. ([restrict access to load balancers](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/restrict-access-to-load-balancer.html))

## What this means for the code

- `src/proxy.ts` already routes by the `Host` header (`hostedRewrite`). That is correct only once the origin lockdown is in place. Before it, anyone who reaches the ALB directly could send any `Host` they like.
- The hosted-page resolver should keep using the exact `Host` value and must match it against `applications.hostedSlug` or `customDomain` exactly, lower-cased, with no wildcard matching.
- The API should never use the host to decide application identity. Identity comes from the verified credential only.
- No code should read `X-Forwarded-Host`. The current code does not read it (checked in `src/`).

## Verification still needed

- Pre-release test: a request through CloudFront arrives at the app with the viewer `Host` (e.g. a hosted slug), and a direct request to the ALB without the secret header gets 403.
- Log one real request and confirm which headers the app receives, before relying on this in production.

## The verification function

`verifyRequestOrigin(request, expectation)` in `src/lib/request-origin.ts` runs each requested check and reports each one as `pass`, `fail` or `skipped`. The request passes only when every requested check passes.

| Check | Option | How it works |
| --- | --- | --- |
| Edge secret | `requireEdgeSecret` | CloudFront adds the `EDGE_SECRET_HEADER` value (default `x-daywalker-edge`). Compared in constant time against `EDGE_SECRET` and `EDGE_SECRET_PREVIOUS`. Values shorter than 32 characters are ignored. |
| Peer is CloudFront | `requireCloudFrontPeer` | The address our ALB recorded (last `X-Forwarded-For` hop, per `TRUST_PROXY_HOPS`) must be in AWS's `ip-ranges.json`, services `CLOUDFRONT` or `CLOUDFRONT_ORIGIN_FACING`. Ranges are cached for 24 hours. |
| IP address | (inside peer check) | `ipInRanges` uses Node's `net.BlockList`, for IPv4, IPv6 and IPv4-mapped IPv6. Malformed addresses never match. |
| Host / subdomain / wildcard | `hosts` | Exact host, or `*.daywalker.host`, which matches exactly one label. `daywalker.host` itself, and `a.b.daywalker.host`, do not match. A wildcard must be the whole first label. |
| Custom domain | `customDomainCname` | The customer's domain must have a CNAME to our distribution's `*.cloudfront.net` name. Ownership is still proven separately by the TXT record. |
| Service call | `serviceSignature` | Header `x-daywalker-service: v1 t=<unix> n=<nonce> s=<hmac>`. HMAC-SHA256 with `SERVICE_SECRET` (or `SERVICE_SECRET_PREVIOUS`) over method, path and query, timestamp, nonce and SHA-256 of the body. Timestamp must be within 5 minutes. Each nonce is stored in Valkey with `SET NX` for 10 minutes, so a replay is refused. If Valkey is unavailable, the request is refused (fail closed). |

### Why these methods

- The **edge secret** shows the request went through our CloudFront. It can leak, so it is rotated and checked at both the ALB and the app.
- The **CloudFront ranges** show the connection came from CloudFront. They are AWS-published, so they stay accurate without us maintaining a list. This is stronger when the ALB security group is also limited to the CloudFront managed prefix list (`com.amazonaws.global.cloudfront.origin-facing`).
- **Host checks** only say what the viewer claims. They are reliable only together with the two checks above, because any client can send any `Host` header to the ALB if it can reach it.
- The **CNAME check** is what makes a customer domain trustworthy. A claimed host with no CNAME to us is refused.
- The **service signature** replaces a plain shared header. A plain header can be captured and replayed. The signature covers the path and body, so it can't be moved to another request.

### Not done

- Wiring into `src/proxy.ts` and the API routes. Turning this on changes live behaviour, so it should go in after pre-release tests.
- The ALB listener rule and the security group in Terraform (see `infra/`).
- Rotating `EDGE_SECRET` and `SERVICE_SECRET` on a schedule.
