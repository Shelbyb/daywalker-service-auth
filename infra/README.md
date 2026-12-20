# Infrastructure (Terraform)

The plan is in `docs/aws-migration-plan.md`. How requests are identified is in `docs/request-identity.md`.

## Stacks

- `edge/`: the CloudFront distribution for the platform and hosted pages, the load balancer that only CloudFront can reach, the edge secret, and DNS. Region `us-east-1`.
- Not yet written: VPC, ECS, RDS, ElastiCache, ECR, Secrets Manager for vendor keys. Each gets its own stack directory.

Each stack has separate `staging` and `production` state. Pass the backend per environment.

## Edge stack

```bash
cd infra/edge
cp backend-staging.hcl.example backend-staging.hcl     # set the state bucket
cp terraform.tfvars.example staging.tfvars              # set VPC, subnets, zones, hostnames
terraform init -backend-config=backend-staging.hcl
terraform plan -var-file=staging.tfvars
terraform apply -var-file=staging.tfvars
```

Certificates are DNS-validated. The first apply waits for validation records to propagate. CloudFront takes 10 to 20 minutes to deploy.

### What it builds, and why

| Piece | Purpose |
| --- | --- |
| `random_password.edge_current` and Secrets Manager `daywalker/edge/<env>` | The shared edge secret. The app reads it as `EDGE_SECRET`. |
| CloudFront `custom_header` | Adds the edge header to every origin request. |
| ALB security group | Port 443 from the AWS managed prefix list `com.amazonaws.global.cloudfront.origin-facing` only. |
| ALB listener default action | `403 Access denied` unless the edge header matches. |
| ALB listener rules | Forward when the header equals the current secret, and the previous one during rotation. |
| `drop_invalid_header_fields` | Malformed header names are dropped before they reach the app. |
| CloudFront origin request policy `AllViewer` | Forwards the viewer `Host`, which hosted-page routing needs. The AWS docs say an ALB needs this. |
| CloudFront cache policy `CachingDisabled` | The app sets caching; the edge doesn't cache API responses. |
| Aliases `auth…` and `*.daywalker.host` | Platform host and every generated hosted subdomain. Customer domains get their own distributions from the app, as before. |

### Rotating the edge secret

1. Note the current value (in Secrets Manager `daywalker/edge/<env>`, `current`).
2. Set `TF_VAR_edge_secret_previous` to that value, and change `edge_rotation_id`.
3. Apply. The load balancer and CloudFront now use the new secret, and the old value is still accepted by the load balancer.
4. Deploy the app with `EDGE_SECRET` and `EDGE_SECRET_PREVIOUS` from the same secret.
5. After every app instance has the new value, apply again with `edge_secret_previous` empty.

## Notes

- The state file holds the edge secret. Use an encrypted S3 bucket with public access blocked and access limited to the deploy role.
- `terraform.tfvars` and `backend-*.hcl` are git-ignored. Account IDs and role ARNs go in them, not in committed files.
- Nothing here has been applied to a real AWS account yet. The configuration validates (`terraform validate`), but `plan` and `apply` need the real VPC, subnets and zone IDs.
