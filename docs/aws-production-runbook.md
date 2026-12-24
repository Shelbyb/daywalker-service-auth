# AWS production runbook

This is the operating guide for the production platform at `https://auth.daywalker.dev`. It covers what runs where, how changes reach production, how to set up a fresh environment, and what to check when something breaks.

The platform moved from DigitalOcean to AWS in December 2026. The migration plan is in [aws-migration-plan.md](aws-migration-plan.md). This runbook is the current reference.

Account `898310714972`, region `us-east-1`.

---

## 1. What runs where

| Component | AWS resource | Stack |
|---|---|---|
| TLS, CDN and hostnames | CloudFront distribution for `auth.daywalker.dev` and `*.daywalker.host`, ACM certificates, Route 53 records | edge |
| Origin load balancer | ALB at `origin.auth.daywalker.dev`. Accepts traffic only when the CloudFront edge secret header is present | edge |
| Application | ECS Fargate service `daywalker-production-app` in cluster `daywalker-production`, 2 tasks, port 3000 | platform |
| Database | RDS PostgreSQL 16, `daywalker-production`, private subnets | platform |
| Cache and rate limits | ElastiCache for Valkey, replication group `daywalker-production`, TLS (`rediss://`) | platform |
| Container images | ECR repository `daywalker-production` | platform |
| Logo uploads | S3 bucket `daywalker-production-logos-898310714972` | platform |
| Network | VPC `vpc-0fde4d8fc2a13fda4` (`10.20.0.0/16`), public and private subnets, one NAT gateway, VPC endpoints | network |
| Secrets | AWS Secrets Manager (see section 4) | all |

Traffic path: browser → CloudFront → ALB → ECS task → RDS and Valkey. Outbound calls (Stripe, SMTP, Twilio) leave through the NAT gateway.

---

## 2. Infrastructure as code

Terraform lives in `infra/`. There are three stacks, and they must be applied in this order because each reads the outputs of the one before it:

1. `infra/network` (VPC, subnets, NAT, endpoints)
2. `infra/edge` (CloudFront, ALB, certificates, DNS)
3. `infra/platform` (ECS, RDS, Valkey, ECR, S3, app secrets, app security group)

State is in S3 bucket `daywalker-terraform-state-898310714972`, keys `daywalker/<stack>/production.tfstate`, with locking through `use_lockfile`. Terraform is pinned to `1.10.5` and each workflow checks the download's SHA-256.

### Workflows

| Workflow | Trigger | What it does |
|---|---|---|
| Terraform network (production) | Push to `main` under `infra/network` (plan only), or manual | Plan. Apply only when run manually with `action=apply` and `confirm=apply-production` |
| Terraform edge (production) | Manual | Same pattern as network. Reads network outputs from state |
| Terraform platform (production) | Manual | Same pattern. Reads network and edge outputs from state |
| Deploy | Manual | Runs unit tests, builds and pushes the image, registers a new task definition, updates the service, waits until it is stable |
| Release | Push to `main` | Runs unit tests, tags the next patch version (`vX.Y.Z`), creates a GitHub release with changelog notes |
| CI | Pull request, and called by Deploy and Release | Lint, type check, unit tests with 80% line coverage |
| Set public signup (production) | Manual | Writes the `signup_enabled` system setting (section 6) |
| Promote platform admin (production) | Manual | Promotes an existing account to ADMIN (section 6) |
| Secret scan | Pull request and push | Scans for committed secrets |
| Destroy staging | Manual | Tears down the staging stack. Staging was removed in December 2026; do not run it against production |

Apply rules, enforced in each workflow's guard step: the run must be on `refs/heads/main`, the actor must be `Shelbyb`, and the confirmation text must match. Plans can be run by the same actor from `main`.

### Roles

Each workflow assumes its own role through GitHub OIDC, with no long-lived keys:

| Role | Used by | Scope |
|---|---|---|
| `daywalker-tf-network`, `daywalker-tf-edge`, `daywalker-tf-platform` | Terraform workflows | Each stack's resources only. Trust is limited to `main` |
| `daywalker-github-deploy` (policy `daywalker-deploy`) | Deploy | ECR push to `daywalker-production`, ECS service and task definition updates, PassRole for the two production task roles |
| `daywalker-admin-promote` | Promote and Set signup | `ecs:RunTask` on the one-off task family, PassRole for the two production task roles |

---

## 3. Deploying the application

1. Merge the change to `main`. Release creates the version tag automatically.
2. Open **Actions → Deploy → Run workflow**, select `main`.
3. Approve the `production` environment when GitHub asks.
4. Deploy runs the unit tests, builds the image from the `Dockerfile`, and pushes it to ECR tagged with the commit SHA.
5. It registers a new task definition revision and updates the service. ECS starts new tasks, waits for them to pass the health check at `/api/health`, then drains the old ones.

Check the result with `GET https://auth.daywalker.dev/api/health`, which should return `200`. Also check that the ECS service shows `running = desired` and the rollout state is `COMPLETED`.

The container runs `prisma migrate deploy` on start (`docker/entrypoint.sh`). A migration that fails stops the new tasks from starting, and the old tasks keep serving.

### Rollback

Revert the offending commit on `main` and run Deploy again. ECS keeps the previous revision's tasks running until the new ones are healthy, so a failed deploy does not take the site down.

---

## 4. Secrets

All secrets are in AWS Secrets Manager in `us-east-1`. Values are never printed to logs or to chat. The app reads them at runtime through its task role, which can read `daywalker/*`.

### Used by the app

| Secret | Contents | Set by |
|---|---|---|
| `daywalker/production/encryption-secret` | Key for encrypting stored secrets and MFA data | Platform stack (`openssl rand -base64 48`) |
| `daywalker/production/jwt-secret` | Session signing | Platform stack |
| `daywalker/production/webhook-secret` | `x-webhook-secret` check for the billing webhook | Platform stack |
| `daywalker/production/consent-fingerprint-secret` | Consent fingerprint hashing | Platform stack |
| `daywalker/production/lease-signing-private-key` | Ed25519 PKCS#8 PEM for access and refresh tokens | Platform stack |
| `daywalker/production/database-url` | PostgreSQL connection string | Platform stack |
| `daywalker/production/valkey-url` | Valkey connection string | Platform stack |
| `daywalker/edge/production` | CloudFront-to-ALB secret header value | Edge stack |
| `daywalker/stripe/secret-key` | Stripe secret key | Admin → Settings → Stripe |
| `daywalker/stripe/platform-webhook-secret` | Signing secret for the platform webhook endpoint | Admin → Settings → Webhook Endpoints, Platform tab |
| `daywalker/stripe/connect-webhook-secret` | Signing secret for the Connect webhook endpoint | Admin → Settings → Webhook Endpoints, Connect tab |
| `daywalker/vendors` | JSON with `smtp_password` and `twilio_auth_token` | Admin → Settings → Email and Twilio |

The database and Valkey URLs are written by Terraform, so they change only when those resources change.

### Not used by the code (cleanup candidates)

These exist from earlier setup and nothing reads them. Confirm and delete them once the platform has been stable for a while:

- `daywalker/production/stripe/*`, `daywalker/production/twilio/*`, `daywalker/production/email/*` (duplicates from the early setup)
- `daywalker/twilio/auth-token` and `daywalker/email/smtp-password` (superseded by `daywalker/vendors`)
- The empty parent names `daywalker/stripe`, `daywalker/twilio`, `daywalker/email`

### Rotation

- `ENCRYPTION_SECRET`: rotating it makes stored Stripe, SMTP and Twilio values unreadable until they are saved again in Admin → Settings.
- `JWT_SECRET` and `LEASE_SIGNING_PRIVATE_KEY`: rotating signs out all sessions and changes the JWKS key, so clients must refresh keys.
- Vendor secrets: save the new value in Admin → Settings. No deploy is needed.

---

## 5. Stripe

The app verifies webhooks against two signing secrets, one for each kind of endpoint:

| Kind | URL | Stripe endpoint type | Secret |
|---|---|---|---|
| Platform | `https://auth.daywalker.dev/api/v1/webhooks/stripe` | Events on your account | `daywalker/stripe/platform-webhook-secret` |
| Connect | `https://auth.daywalker.dev/api/v1/webhooks/stripe-connect` | Events on connected accounts | `daywalker/stripe/connect-webhook-secret` |

Setup:
1. In Stripe, go to **Developers → Webhooks → Add endpoint** and create one endpoint of each kind with the URLs above.
2. Copy each endpoint's signing secret (`whsec_…`).
3. In **Admin → Settings**, open the matching tab under **Webhook Endpoints** and save the secret.
4. Save the publishable and secret keys under **Stripe Credentials** and run **Test Stripe Connection**.

Without a secret key, paid checkouts are simulated in development and refused in production.

---

## 6. First-time setup of the platform

Run these once after a fresh deploy, in this order:

1. **Email.** Confirm `daywalker/vendors` has `smtp_password`. In **Admin → Settings → Email**, set the SMTP host, port and from address. The app uses `smtp_password` from the vendor secret. Send a test message.
2. **Signup.** Run **Set public signup (production)** with `enabled=true` and `confirm=set-signup`. Public signup stays off until this runs. When you are done with it, run the same workflow with `enabled=false` if you want signup closed.
3. **Create the admin account.** Sign up at `https://auth.daywalker.dev/signup` with the admin's email and verify it.
4. **Promote it.** Run **Promote platform admin (production)** with that email and `confirm=promote-admin`. This sets `role=ADMIN` and marks the email as verified.
5. **Stripe.** Follow section 5.
6. **Twilio (optional).** Save the auth token in **Admin → Settings → Twilio**.

How the one-off workflows run: both start a single task from the `daywalker-production-oneoff` task definition. That definition is the production app image with a shell entrypoint, so the command runs instead of the web server. The SQL is base64-encoded in the command. The workflow waits for the task and fails if its exit code is not `0`.

---

## 7. Releases and versions

- Every push to `main` runs Release. It tags the next patch version after the latest `v*` tag.
- The first tag, `v1.0.0`, takes its notes from the whole of `CHANGELOG.md`. Later tags use only the sections added since the previous tag.
- Add a changelog section for each user-visible change.

---

## 8. Health, monitoring and logs

- Liveness and database check: `GET /api/health` (200 or 503).
- Public status page: `https://auth.daywalker.dev/status`, from `GET /api/v1/status`.
- Application logs: CloudWatch log group `/daywalker/production/app`.
- Filter for errors with `aws logs filter-log-events --log-group-name /daywalker/production/app --filter-pattern '?Error'`.

Known startup message: `[Valkey] Connection warning (using in-memory fallback)` means the app cannot reach Valkey. Rate limits and nonce checks then work per instance, not across instances. See section 9.

---

## 9. Known gaps (from the December 2026 audit)

These are open items. Each one has a short fix, but none has been applied yet.

1. **Valkey connectivity. Resolved.** The app's security group was missing the outbound rule for port 6379 (the rule now lives in `infra/platform/compute.tf`, and the platform apply succeeded). The logs show `[Valkey] Connected successfully` for `master.daywalker-production…:6379` with TLS. If `[Valkey] Connection warning` reappears, check the app security group's egress to `sg-0c93d999432b0a274`.
2. **Client IP header. Open.** `CLIENT_IP_HEADER` is empty and `TRUST_PROXY_HOPS=1`. The request path is viewer → CloudFront → ALB → app. CloudFront appends the viewer address to `X-Forwarded-For`, and the ALB appends the address of the CloudFront edge it received from. With one trusted hop the app reads the last entry, which is the CloudFront edge address, not the viewer. IP allowlists would then check the wrong address. The likely fix is `TRUST_PROXY_HOPS=2`, but confirm it with a test request that echoes the address the app sees before changing the production config.
3. **DigitalOcean leftovers. Removed** from the repo (`.do/app.yaml`, `do:pull-spec`, the pre-commit hook). Provider-specific names remain only where they describe what customers can do, such as the SDK's `--do-app` option.
4. **Legacy IAM user.** `daywalker-terraform` still has an active access key, no MFA, and broad permissions. Delete it, after confirming nothing uses it.
5. **Unused secrets.** See section 4.
6. **Marketing page.** The root `/` in this repository is the signed-in dashboard (`src/app/(dashboard)/page.tsx`). Signed-out visitors are redirected to `/login`. No marketing or landing page exists in this repository or its git history. `https://www.daywalker.dev` and `https://daywalker.dev` are served by a separate site, so the marketing page, if it was meant to be on `auth.daywalker.dev`, must be rebuilt here.
