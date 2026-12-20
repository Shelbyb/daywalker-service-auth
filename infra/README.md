# Infrastructure (Terraform)

No Terraform code exists yet. The plan is in `docs/aws-migration-plan.md`: one configuration in this directory, with separate `staging` and `production` state, in `us-east-1`.

How requests are identified (host, API route, application, client IP, origin lockdown) is in `docs/request-identity.md`. The stack must implement the origin lockdown described there before hosted pages go live.
