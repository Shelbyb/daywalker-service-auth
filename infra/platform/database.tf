resource "random_password" "db" {
  length  = 40
  special = false
}

resource "aws_secretsmanager_secret" "database_url" {
  name                    = "daywalker/${var.environment}/database-url"
  description             = "DATABASE_URL for the app in ${var.environment}."
  recovery_window_in_days = 7
}

resource "aws_secretsmanager_secret_version" "database_url" {
  secret_id = aws_secretsmanager_secret.database_url.id
  secret_string = format(
    "postgresql://daywalker:%s@%s:%s/daywalker?schema=public&sslmode=require",
    random_password.db.result,
    aws_db_instance.main.address,
    aws_db_instance.main.port
  )
}

resource "aws_db_subnet_group" "main" {
  name       = "daywalker-${var.environment}"
  subnet_ids = var.private_subnet_ids
}

resource "aws_security_group" "db" {
  name        = "daywalker-${var.environment}-db"
  description = "Postgres from inside the VPC only"
  vpc_id      = var.vpc_id

  # Ingress rules are managed as separate aws_security_group_rule resources.
  lifecycle {
    ignore_changes = [ingress]
  }

}

# Separate rule instead of an inline ingress block, so it doesn't conflict with db_from_app in compute.tf.
resource "aws_security_group_rule" "db_from_vpc" {
  type              = "ingress"
  description       = "Postgres from the VPC"
  from_port         = 5432
  to_port           = 5432
  protocol          = "tcp"
  security_group_id = aws_security_group.db.id
  cidr_blocks       = [var.vpc_cidr]
}

resource "aws_db_parameter_group" "postgres16" {
  name   = "daywalker-${var.environment}-pg16"
  family = "postgres16"

  parameter {
    name  = "rds.force_ssl"
    value = "1"
  }
}

resource "aws_db_instance" "main" {
  identifier     = "daywalker-${var.environment}"
  engine         = "postgres"
  engine_version = "16"
  instance_class = var.db_instance_class

  allocated_storage     = var.db_allocated_storage
  max_allocated_storage = var.db_max_allocated_storage
  storage_type          = "gp3"
  storage_encrypted     = true

  db_name  = "daywalker"
  username = "daywalker"
  password = random_password.db.result

  db_subnet_group_name   = aws_db_subnet_group.main.name
  vpc_security_group_ids = [aws_security_group.db.id]
  publicly_accessible    = false
  parameter_group_name   = aws_db_parameter_group.postgres16.name
  multi_az               = var.db_multi_az

  backup_retention_period      = var.db_backup_retention_days
  backup_window                = "07:00-08:00"
  maintenance_window           = "sun:08:30-sun:09:30"
  auto_minor_version_upgrade   = true
  copy_tags_to_snapshot        = true
  performance_insights_enabled = true

  deletion_protection       = var.environment == "production"
  skip_final_snapshot       = var.environment != "production"
  final_snapshot_identifier = var.environment == "production" ? "daywalker-${var.environment}-final" : null
}
