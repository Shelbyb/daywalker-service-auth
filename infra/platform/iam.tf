# Runtime role for the app containers. The execution role (compute.tf) only pulls images and injects
# the secrets listed in the task definition; this role is what the running app uses via the AWS SDK.

data "aws_caller_identity" "current" {}

resource "aws_iam_role" "app_task" {
  name = "daywalker-${var.environment}-app-task"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "ecs-tasks.amazonaws.com" }
      Action    = "sts:AssumeRole"
      Condition = {
        ArnLike      = { "aws:SourceArn" = "arn:aws:ecs:${var.region}:${data.aws_caller_identity.current.account_id}:*" }
        StringEquals = { "aws:SourceAccount" = data.aws_caller_identity.current.account_id }
      }
    }]
  })
}

resource "aws_iam_role_policy" "app_task" {
  name = "app-runtime"
  role = aws_iam_role.app_task.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        # Vendor secrets (Stripe, SMTP, Twilio) are read and, from the admin settings page, written.
        # SECRET_NAMES in src/lib/secrets/index.ts uses unprefixed daywalker/<vendor>/... names.
        Sid      = "VendorSecrets"
        Effect   = "Allow"
        Action   = ["secretsmanager:GetSecretValue", "secretsmanager:PutSecretValue", "secretsmanager:CreateSecret"]
        Resource = "arn:aws:secretsmanager:${var.region}:${data.aws_caller_identity.current.account_id}:secret:daywalker/*"
      },
      {
        # Logo uploads: the app presigns PUT/GET URLs, so it needs object access under logos/ only.
        Sid      = "LogoObjects"
        Effect   = "Allow"
        Action   = ["s3:PutObject", "s3:GetObject", "s3:DeleteObject"]
        Resource = "${aws_s3_bucket.logos.arn}/logos/*"
      },
      {
        Sid      = "LogoList"
        Effect   = "Allow"
        Action   = ["s3:ListBucket"]
        Resource = aws_s3_bucket.logos.arn
        Condition = {
          StringLike = { "s3:prefix" = ["logos/*"] }
        }
      },
      {
        # Custom domains: the app requests and reads one ACM certificate per verified domain. ACM only
        # issues certificates for CloudFront in us-east-1, so the request is limited to that region.
        # Certificate ARNs can't be known before the request, so the resource is "*".
        Sid      = "HostedDomainCertificates"
        Effect   = "Allow"
        Action   = ["acm:RequestCertificate", "acm:DescribeCertificate"]
        Resource = "*"
        Condition = {
          StringEquals = { "aws:RequestedRegion" = "us-east-1" }
        }
      },
      {
        # Custom domains: one CloudFront distribution per verified domain, created and read by the app.
        # CloudFront is global and its API doesn't support resource-level limits on create.
        Sid    = "HostedDomainDistributions"
        Effect = "Allow"
        Action = [
          "cloudfront:CreateDistribution",
          "cloudfront:GetDistribution",
          "cloudfront:GetDistributionConfig",
          "cloudfront:UpdateDistribution",
        ]
        Resource = "*"
      },
    ]
  })
}
