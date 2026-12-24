# Plan: moving the platform from DigitalOcean to AWS

> **Status: complete (December 2026).** Production runs on AWS. The current reference is [aws-production-runbook.md](aws-production-runbook.md). The table below describes the DigitalOcean setup that was replaced, and is kept for history.

Originally written as a plan. This document lists what ran on DigitalOcean, what each piece becomes on AWS, what code changes the move needs, and the order of work.

## 1. What runs today

| Piece | Today | Where it's configured |
| --- | --- | --- |
| App | DigitalOcean App Platform, 2–6 instances, autoscaling on requests per second, from `Dockerfile` | `.do/app.yaml` |
| Hostname | `auth.daywalker.dev` (App Platform managed certificate) | `.do/app.yaml` |
| PostgreSQL | DigitalOcean Managed PostgreSQL 16, plus a read replica used through `DATABASE_READ_URL` | `.do/app.yaml`, `DATABASE_URL`, `DATABASE_READ_URL` |
| Valkey | DigitalOcean Managed Valkey 9, TLS (`rediss://`) | `VALKEY_URL` |
| Secrets | App Platform encrypted env vars: `JWT_SECRET`, `WEBHOOK_SECRET`, `ENCRYPTION_SECRET`, `LEASE_SIGNING_PRIVATE_KEY`, `FONTAWESOME_PACKAGE_TOKEN` | `.do/app.yaml` |
| Vendor secrets | Stripe, SMTP, and Twilio credentials in AWS Secrets Manager (`src/lib/secrets/aws.ts`); non-secret settings in `system_settings` | `AWS_REGION`, default AWS credential chain |
| Logos | S3 bucket with a public base URL (`src/lib/s3-logos.ts`) | `S3_LOGO_BUCKET`, `AWS_REGION`, `S3_PUBLIC_BASE_URL` |
| Client IP | `CLIENT_IP_HEADER=do-connecting-ip`, set by the DigitalOcean edge | `src/lib/env.ts` |
| Migrations | Run on container start (`docker/entrypoint.sh`), unless `RUN_MIGRATIONS=false` | `Dockerfile` |
| CI | GitHub Actions against Postgres 16 and Valkey 9 service containers | `.github/workflows/ci.yml` |

Some of this is already on AWS: Secrets Manager and S3 are in use, so the move extends existing integrations rather than introducing them.

## 2. Target architecture

**Recommended for AWS, cheapest that stays automated:**

- **Compute:** ECS on Fargate, behind an Application Load Balancer (ALB), built from the same `Dockerfile`, with images in ECR. Two tasks minimum to match today's floor, with target-tracking autoscaling on requests per count. App Runner is simpler but is a poorer fit for per-customer domains and shared-memory-free scaling; ECS is the better default if we want the same control as today.
- **TLS for `auth.daywalker.dev`:** ACM certificate on the ALB, DNS-validated in Route 53.
- **Hosted pages (`*.daywalker.host` and customer domains):** still to be decided. One CloudFront distribution holds one ACM certificate, and that certificate must cover every alias on it, so a single distribution can't serve many customer domains. Options:
  1. **One CloudFront distribution per customer domain.** Simple and free per certificate. The account quota is 250 distributions by default, adjustable. Each distribution needs its own alias and certificate.
  2. **ALB with SNI.** One listener holds several ACM certificates (25 by default, adjustable), so customer domains attach to the existing load balancer. A fixed monthly cost of about $20, which we already pay for the app.
  3. **CloudFront SaaS Manager.** Built for many tenant domains behind one distribution. More setup and a higher cost, so only worth it at a larger scale.
  The custom-domain automation is written against whichever option is chosen. Option 2 keeps one origin for everything, so it's the lowest-risk choice to start.
- **PostgreSQL:** RDS for PostgreSQL 16, a single `db.t4g` instance to start, with a read replica only when traffic needs it. `DATABASE_READ_URL` points at the replica or, until one exists, at the primary.
- **Valkey:** ElastiCache for Valkey (node-based, `cache.t4g.micro` to start, or serverless if usage is bursty), TLS enabled, `VALKEY_URL` as `rediss://`.
- **Secrets:** Secrets Manager for the five app secrets above, injected into ECS task definitions. Vendor secrets stay where they are.
- **DNS:** Route 53 for `daywalker.dev` and a new hosted zone for `daywalker.host`.
- **Infrastructure as code:** one Terraform configuration in `infra/`, with separate `staging` and `production` state. Nothing is created by hand, so the stack can be rebuilt.

**Rough monthly cost, before traffic** (approximate; confirm in the AWS pricing calculator before committing):

| Item | Approx. |
| --- | --- |
| ALB | ~$20 |
| Fargate, 2 tasks at 0.5 vCPU / 1 GB | ~$30 |
| RDS `db.t4g.micro`, single-AZ, 20 GB | ~$15–20 |
| ElastiCache `cache.t4g.micro` | ~$12 |
| CloudFront, Route 53, ECR, logs, Secrets Manager | a few dollars at low traffic |

Multi-AZ RDS and a read replica each roughly double their line. Start single-AZ in staging and decide for production once there is real traffic.

## 3. Code changes the move needs

These are the parts where the current code assumes DigitalOcean or a single origin. Each should land as its own PR before cutover.

1. **Client IP.** `CLIENT_IP_HEADER=do-connecting-ip` is specific to App Platform. On ALB and CloudFront the connecting address arrives in `X-Forwarded-For`, appended by each hop. The allowlist code must take only the hop the platform appended, not the first value (which the client can set). Needs a review of `src/lib/env.ts` and `src/lib/caller-allowlist.ts` and tests with spoofed `X-Forwarded-For` values. The README already warns that DNS proof fails behind load balancers; that stays true and is documented.
2. **Health checks.** `GET /api/health` already exists and returns 503 when PostgreSQL is down. The ALB target-group health check uses it; no code change, but the ALB should be configured to expect `200`.
3. **Migrations.** Keep `prisma migrate deploy` on container start for staging. In production, run it as a separate one-off ECS task before the service rolls, and set `RUN_MIGRATIONS=false` on the service, so two tasks never race on a migration.
4. **Hosted-page routing.** The proxy resolves `Host` headers through `/api/v1/hosted/resolve` (added in PR #41). Behind CloudFront, the origin request must forward the viewer `Host` header, or the proxy will see the ALB name. The CloudFront origin policy is part of the infrastructure, and it needs a test on staging.
5. **Secret transfer.** `ENCRYPTION_SECRET` must be copied to Secrets Manager exactly as it is on DigitalOcean. The encrypted Stripe, SMTP, Twilio, and MFA secrets depend on it. If it can't be copied, re-enter those settings under Admin → Settings after cutover, and users with MFA re-enroll.
6. **`LEASE_SIGNING_PRIVATE_KEY` and `JWT_SECRET`.** Copy them unchanged. Rotating either invalidates issued leases and sessions.

## 4. Data migration and cutover

The repository already has `npm run db:transfer`, which dumps the source database, refuses a non-empty target, restores in one transaction, and checks row counts. Use it with `TARGET_DATABASE_URL` pointing at RDS.

1. Build staging entirely on AWS from the IaC. Run the full test suite against it, and exercise sign-in (password, TOTP, SMS, email codes), token issue and validate, Stripe checkout in test mode, and the hosted pages.
2. Dress rehearsal: transfer a copy of production data into RDS staging and confirm row counts.
3. Production cutover, in a short maintenance window:
   1. Lower the DNS TTL on `auth.daywalker.dev` ahead of time.
   2. Put DigitalOcean in read-only maintenance (or stop writes at the app).
   3. Take the final dump and restore it into RDS (`db:transfer`).
   4. Point `auth.daywalker.dev` at the ALB and check `/api/health` and a full sign-in.
   5. Re-enter vendor secrets only if `ENCRYPTION_SECRET` could not be copied.
4. **Rollback:** keep the DigitalOcean app and its database intact for at least a week after cutover. Rolling back means pointing DNS back and accepting that writes made on AWS are lost, so the rollback decision has to be made within the maintenance window.

## 5. Order of work

Following the standing rule: each phase is a PR, marked ready, and merged.

1. **Finish the code roadmap** on DigitalOcean first, so the move carries no new features: custom-domain verification and status, the ACM and CloudFront automation written against a configurable provider, and the remaining items in the roadmap (quotas, profile, consent fingerprints).
2. **Code changes for AWS** (section 3, items 1 and 3): client-IP handling with tests, and the migration-as-a-task option. Still deployable to DigitalOcean.
3. **IaC for staging** in `infra/` (Terraform): VPC, ALB, ECS, RDS, ElastiCache, Route 53, ACM, Secrets Manager, ECR, CloudFront for hosted pages.
4. **Staging deploy and verification** (section 4, step 1).
5. **Production infrastructure** from the same IaC, and the dress rehearsal (step 2).
6. **Cutover** (step 3), then a week on standby before decommissioning DigitalOcean.

## 6. Decisions and open items

**Decided**

- **Infrastructure as code:** Terraform, one configuration in `infra/` with separate `staging` and `production` state.
- **Region:** `us-east-1` for everything, which also keeps CloudFront certificates in the same region.

**Open**

- **"Verify Connect".** The roadmap lists Connect as something to verify in staging alongside Secrets Manager and S3. The codebase has no Amazon Connect integration, and the person who wrote the list has to say what it means. Until then it is not in the staging checks.
- **Production database sizing and Multi-AZ.** Decide once staging shows real load and the budget is known.
