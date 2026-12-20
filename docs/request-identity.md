# How the platform knows which host and API a request is for

Status: design, from AWS documentation. Not yet tested against a live stack.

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

- Staging test: a request through CloudFront arrives at the app with the viewer `Host` (e.g. a hosted slug), and a direct request to the ALB without the secret header gets 403.
- Log one real request and confirm which headers the app receives, before relying on this in production.
