# Valkey cache for rate limits, consent counters and origin events. Private to the VPC, TLS only.

resource "aws_elasticache_subnet_group" "valkey" {
  name       = "daywalker-${var.environment}-valkey"
  subnet_ids = var.private_subnet_ids
}

resource "aws_security_group" "valkey" {
  name        = "daywalker-${var.environment}-valkey"
  description = "Valkey: only app tasks may connect"
  vpc_id      = var.vpc_id

  ingress {
    description     = "Valkey from app tasks"
    from_port       = 6379
    to_port         = 6379
    protocol        = "tcp"
    security_groups = [aws_security_group.app.id]
  }
}

resource "random_password" "valkey_auth" {
  length  = 48
  special = false
}

resource "aws_secretsmanager_secret" "valkey_url" {
  name                    = "daywalker/${var.environment}/valkey-url"
  description             = "VALKEY_URL (rediss://, with auth token) for the app in ${var.environment}."
  recovery_window_in_days = 7
}

resource "aws_secretsmanager_secret_version" "valkey_url" {
  secret_id     = aws_secretsmanager_secret.valkey_url.id
  secret_string = "rediss://:${random_password.valkey_auth.result}@${aws_elasticache_replication_group.valkey.primary_endpoint_address}:6379"
}

resource "aws_elasticache_replication_group" "valkey" {
  replication_group_id       = "daywalker-${var.environment}"
  description                = "Daywalker ${var.environment} cache"
  engine                     = "valkey"
  engine_version             = "8.0"
  node_type                  = "cache.t4g.small"
  num_cache_clusters         = 2
  automatic_failover_enabled = true
  multi_az_enabled           = true
  port                       = 6379
  subnet_group_name          = aws_elasticache_subnet_group.valkey.name
  security_group_ids         = [aws_security_group.valkey.id]
  at_rest_encryption_enabled = true
  transit_encryption_enabled = true
  auth_token                 = random_password.valkey_auth.result
  snapshot_retention_limit   = 1
}
