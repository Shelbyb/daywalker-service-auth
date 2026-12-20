# Hosted pages and custom domains

Hosted pages (sign-in and storefront) live at `<slug>.daywalker.host` for every application. Premium owners can also use their own domain, such as `shop.example.com`.

## How a custom domain goes live

1. **Set** the domain (`PUT /api/v1/applications/:id/hosted/domain`). It starts as `PENDING`. The response has the TXT record to publish at `_daywalker-verify.<domain>`.
2. **Verify** (`POST .../hosted/domain/verify`). It becomes `VERIFIED` once the TXT record is found.
3. **Certificate** (`POST .../hosted/domain/certificate`). An ACM certificate is requested in `us-east-1`. The owner publishes the CNAME it returns to validate the certificate. `GET` on the same path shows the status.
4. **Activate** (`POST .../hosted/domain/activate`). Once the certificate is `ISSUED`, a CloudFront distribution is created for the domain (only once). The response gives the CNAME to create: the domain points at the distribution's `dXXXX.cloudfront.net` name. The domain becomes `ACTIVE` once CloudFront reports the distribution as `Deployed`. Calling the endpoint again refreshes that status.
5. **Remove** (`DELETE .../hosted/domain`). The distribution is disabled and its alias removed, so the domain stops being served and can be used again. CloudFront deletes a distribution only when it's disabled and deployed, so the disabled distribution is cleaned up later.

Plans need `customDomains` enabled (see the Tier settings). Administrators can do every step for any application.

## Infrastructure

- **One CloudFront distribution per customer domain.** Each has the customer's domain as its only alias, the domain's ACM certificate, and the hosted load balancer as its origin. Caching is off, because hosted pages are dynamic. All viewer headers and cookies are forwarded, so the proxy sees the customer's `Host` and can route it.
- **Certificates** are ACM certificates in `us-east-1`, which CloudFront requires. They're free.
- **Customer DNS:** a CNAME from the domain to the distribution's `dXXXX.cloudfront.net` name.

### Environment variables

| Variable | Purpose |
| --- | --- |
| `HOSTED_ORIGIN_DOMAIN` | The hosted load balancer's DNS name, used as the CloudFront origin. The origin is HTTPS only. |

### IAM

- `cloudfront:CreateDistribution`, `GetDistribution`, `GetDistributionConfig`, `UpdateDistribution`
- `acm:RequestCertificate`, `acm:DescribeCertificate`

### Quotas

- **Distributions:** 250 per account by default. Request an increase in Service Quotas before the count gets close (about 200), since each customer domain uses one.
- **Deployment time:** a new distribution takes about 10 to 15 minutes to deploy, and a change to one (such as disabling it) takes about as long. Owners see `VERIFIED` until it's done, and `ACTIVE` after.
- **Cleanup:** removed domains leave disabled distributions behind. A scheduled job should delete those that are disabled and deployed.

### Costs

Per-distribution charges are zero. Usage is covered by the always-free tier (1 TB and 10M requests a month), then about $0.085 per GB out. Confirm current prices in the AWS pricing calculator.

## Alternative considered: ALB with SNI

Customer certificates could instead go on the existing load balancer's HTTPS listener (SNI). That costs nothing extra up to 25 domains, but the listener holds only 25 certificates by default, so growth means more load balancers, and changes take seconds rather than minutes. We chose CloudFront so the platform doesn't depend on that per-listener limit.
