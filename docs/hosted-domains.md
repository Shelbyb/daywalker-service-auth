# Hosted pages and custom domains

Hosted pages (sign-in and storefront) live at `<slug>.daywalker.host` for every application. Premium owners can also use their own domain, such as `shop.example.com`.

## How a custom domain goes live

1. **Set** the domain (`PUT /api/v1/applications/:id/hosted/domain`). The domain starts as `PENDING`. The owner publishes the TXT record in the response at `_daywalker-verify.<domain>`.
2. **Verify** (`POST .../hosted/domain/verify`). The domain becomes `VERIFIED` when the TXT record is found.
3. **Certificate** (`POST .../hosted/domain/certificate`). An ACM certificate is requested in `us-east-1`. The owner publishes the CNAME it returns to prove control of the domain. `GET` on the same path shows the status.
4. **Activate** (`POST .../hosted/domain/activate`). Once the certificate is `ISSUED`, it's added to the hosted load balancer's HTTPS listener and the domain becomes `ACTIVE`. The response says which CNAME to create. Traffic arrives once that CNAME points at the load balancer.
5. **Remove** (`DELETE .../hosted/domain`). The certificate is taken off the listener first, so the domain stops being served.

Plans need `customDomains` enabled (see the Tier settings). Administrators can do every step for any application.

## Infrastructure (current design: ALB with SNI)

- One HTTPS listener on the application load balancer. Each customer domain's ACM certificate is added to it (SNI), so there is one origin for everything.
- Certificates are free. The load balancer is the one already needed for the app, about $16 a month plus usage.
- The load balancer forwards the `Host` header, so the proxy can route hosted addresses without any change.

### Environment variables

| Variable | Purpose |
| --- | --- |
| `HOSTED_ALB_LISTENER_ARN` | ARN of the HTTPS listener that holds customer certificates |
| `HOSTED_ALB_DNS_NAME` | The load balancer's DNS name, returned to owners as the CNAME target |
| `AWS_REGION` | Region of the load balancer |

Certificates are requested in `us-east-1` regardless of `AWS_REGION`, because that's where ACM certificates must live for CloudFront. Keep that in mind for the per-domain option below.

The IAM role needs `elasticloadbalancing:DescribeListenerCertificates`, `AddListenerCertificates` and `RemoveListenerCertificates` on the listener, and `acm:RequestCertificate` and `acm:DescribeCertificate`.

### Capacity

A listener holds **25 certificates by default**. The code refuses to add a 26th and returns `503` to the owner.

- **First, raise the quota.** Ask for an increase on "Certificates per Application Load Balancer" in Service Quotas. Keep it modest and check the current limit before asking.
- **Then, add a second load balancer.** Create another ALB with its own HTTPS listener. This needs per-application columns for the listener ARN and DNS name (today they're single environment variables), and the activation route should pick the listener with room.

## Expanding to per-domain CloudFront

Use this when the ALB listener can't grow enough, or when per-domain distributions become cheaper because traffic is very low. Each customer domain then gets its own CloudFront distribution.

1. **Create the distribution.** One distribution per domain, with the load balancer as its origin, the customer domain as its only alias, and the domain's ACM certificate (which must already be in `us-east-1`). Forward the `Host` and `Authorization` headers and cookies, and don't cache, because hosted pages are dynamic.
2. **Store the distribution.** Add a column for its ID and its CloudFront domain name (`dXXXX.cloudfront.net`) on the application, so the activation route can point to it.
3. **Switch the CNAME.** The owner changes their CNAME from the load balancer name to the CloudFront domain name. Wait for it to propagate before the next step.
4. **Remove from the ALB.** Call `RemoveListenerCertificates` for the domain's certificate, so it no longer sits on the listener.
5. **Deploy time.** A new distribution takes about 10 to 15 minutes to deploy, and deleting one takes about as long. Automate the wait, and let the owner see "activating" until it's done.
6. **Quotas.** The default is 250 distributions per account. Request an increase before the number gets close.

The move is per domain, so customers can be migrated one at a time. The proxy resolves hosted addresses the same way regardless of which path a domain took.

## Costs

| Option | Fixed cost | Usage |
| --- | --- | --- |
| ALB with SNI | About $16 a month (shared with the app) | Load balancer capacity units, a few dollars a month at low traffic |
| Per-domain CloudFront | None | Covered by the always-free tier (1 TB and 10M requests a month), then about $0.085 per GB |

Confirm current prices in the AWS pricing calculator before committing.
