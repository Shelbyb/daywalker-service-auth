locals {
  name = "daywalker-${var.environment}"
}

# ---------------------------------------------------------------------------
# Edge secret: generated here, stored in Secrets Manager. CloudFront sends it to the origin; the load
# balancer and the app both check it. The value is also in Terraform state, so the state bucket must be
# encrypted and access-restricted.
# ---------------------------------------------------------------------------

resource "random_password" "edge_current" {
  length  = 48
  special = false

  keepers = {
    rotation = var.edge_rotation_id
  }
}

# EDGE_SECRET_PREVIOUS must never be empty: Fargate rejects an empty secret value at task start. Until a
# rotation passes the old current secret in edge_secret_previous, this placeholder is stored instead.
# CloudFront never sends it, so it only keeps the field populated and the load balancer rule valid.
resource "random_password" "edge_placeholder_previous" {
  length  = 48
  special = false
}

locals {
  previous_secret = var.edge_secret_previous != "" ? var.edge_secret_previous : random_password.edge_placeholder_previous.result
}

resource "aws_secretsmanager_secret" "edge" {
  name                    = "daywalker/edge/${var.environment}"
  description             = "CloudFront-to-origin edge secret for ${var.environment}. Read by the app as EDGE_SECRET and EDGE_SECRET_PREVIOUS."
  recovery_window_in_days = 7
}

resource "aws_secretsmanager_secret_version" "edge" {
  secret_id = aws_secretsmanager_secret.edge.id
  secret_string = jsonencode({
    header_name = var.edge_header_name
    current     = random_password.edge_current.result
    previous    = local.previous_secret
  })
}
