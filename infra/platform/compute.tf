resource "aws_ecs_cluster" "main" {
  name = "daywalker-${var.environment}"

  setting {
    name  = "containerInsights"
    value = "enabled"
  }
}

resource "aws_cloudwatch_log_group" "app" {
  name              = "/daywalker/${var.environment}/app"
  retention_in_days = var.log_retention_days
}

resource "aws_iam_role" "execution" {
  name = "daywalker-${var.environment}-ecs-execution"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "ecs-tasks.amazonaws.com" }
      Action    = "sts:AssumeRole"
    }]
  })
}

resource "aws_iam_role_policy_attachment" "execution" {
  role       = aws_iam_role.execution.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy"
}

# App secrets generated with openssl and stored out of band; looked up by name.
data "aws_secretsmanager_secret" "app" {
  for_each = toset(["encryption-secret", "jwt-secret", "webhook-secret", "consent-fingerprint-secret", "lease-signing-private-key"])
  name     = "daywalker/${var.environment}/${each.key}"
}

# The execution role reads only the secrets this stack injects.
resource "aws_iam_role_policy" "execution_secrets" {
  name = "read-injected-secrets"
  role = aws_iam_role.execution.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect = "Allow"
      Action = ["secretsmanager:GetSecretValue"]
      Resource = concat(
        [var.edge_secret_arn, aws_secretsmanager_secret.database_url.arn, aws_secretsmanager_secret.valkey_url.arn],
        [for s in data.aws_secretsmanager_secret.app : s.arn]
      )
    }]
  })
}

resource "aws_security_group" "app" {
  name        = "daywalker-${var.environment}-app"
  description = "App tasks: only the load balancer may connect"
  vpc_id      = var.vpc_id

  ingress {
    description     = "From the load balancer"
    from_port       = var.app_port
    to_port         = var.app_port
    protocol        = "tcp"
    security_groups = [var.load_balancer_security_group_id]
  }

}

# Outbound rules are separate resources, not inline egress blocks. Inline blocks replace every
# egress rule on each apply, which would delete the Valkey rule below.
resource "aws_security_group_rule" "app_https_egress" {
  type              = "egress"
  description       = "HTTPS to AWS APIs and vendors (via endpoints or NAT)"
  from_port         = 443
  to_port           = 443
  protocol          = "tcp"
  cidr_blocks       = ["0.0.0.0/0"]
  security_group_id = aws_security_group.app.id
}

resource "aws_security_group_rule" "app_postgres_egress" {
  type              = "egress"
  description       = "Postgres inside the VPC"
  from_port         = 5432
  to_port           = 5432
  protocol          = "tcp"
  cidr_blocks       = [var.vpc_cidr]
  security_group_id = aws_security_group.app.id
}

# SMTP submission (STARTTLS and implicit TLS) to the email provider. Provider IPs are not fixed, so the
# destination is open on these two ports only.
resource "aws_security_group_rule" "app_smtp_egress" {
  for_each          = toset(["587", "465"])
  type              = "egress"
  description       = "SMTP ${each.value} to the email provider"
  from_port         = tonumber(each.value)
  to_port           = tonumber(each.value)
  protocol          = "tcp"
  cidr_blocks       = ["0.0.0.0/0"]
  security_group_id = aws_security_group.app.id
}

# Separate rules, as for the database, so the app and Valkey groups don't reference each other inline.
resource "aws_security_group_rule" "app_to_valkey" {
  type                     = "egress"
  description              = "Valkey from app tasks"
  from_port                = 6379
  to_port                  = 6379
  protocol                 = "tcp"
  security_group_id        = aws_security_group.app.id
  source_security_group_id = aws_security_group.valkey.id
}

# Allow the app's security group to reach the database.
resource "aws_security_group_rule" "db_from_app" {
  type                     = "ingress"
  description              = "Postgres from app tasks"
  from_port                = 5432
  to_port                  = 5432
  protocol                 = "tcp"
  security_group_id        = aws_security_group.db.id
  source_security_group_id = aws_security_group.app.id
}

resource "aws_ecs_task_definition" "app" {
  family                   = "daywalker-${var.environment}-app"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = tostring(var.app_cpu)
  memory                   = tostring(var.app_memory)
  execution_role_arn       = aws_iam_role.execution.arn
  task_role_arn            = aws_iam_role.app_task.arn

  runtime_platform {
    operating_system_family = "LINUX"
    cpu_architecture        = "X86_64"
  }

  container_definitions = jsonencode([{
    name      = "app"
    image     = var.app_image
    essential = true

    portMappings = [{ containerPort = var.app_port, protocol = "tcp" }]

    environment = [
      { name = "NODE_ENV", value = "production" },
      { name = "CLIENT_IP_HEADER", value = "" },
      { name = "TRUST_PROXY_HOPS", value = "1" },
      { name = "EDGE_SECRET_HEADER", value = "x-daywalker-edge" },
      { name = "AWS_REGION", value = var.region },
      { name = "APP_ENV", value = var.environment },
      { name = "NEXT_PUBLIC_APP_URL", value = var.app_public_url },
      { name = "APP_URL", value = var.app_public_url },
      { name = "S3_LOGO_BUCKET", value = aws_s3_bucket.logos.bucket },
      { name = "S3_PUBLIC_BASE_URL", value = "https://${aws_s3_bucket.logos.bucket_regional_domain_name}" },
    ]

    secrets = [
      { name = "DATABASE_URL", valueFrom = aws_secretsmanager_secret.database_url.arn },
      { name = "EDGE_SECRET", valueFrom = "${var.edge_secret_arn}:current::" },
      { name = "EDGE_SECRET_PREVIOUS", valueFrom = "${var.edge_secret_arn}:previous::" },
      { name = "VALKEY_URL", valueFrom = aws_secretsmanager_secret.valkey_url.arn },
      { name = "ENCRYPTION_SECRET", valueFrom = data.aws_secretsmanager_secret.app["encryption-secret"].arn },
      { name = "JWT_SECRET", valueFrom = data.aws_secretsmanager_secret.app["jwt-secret"].arn },
      { name = "WEBHOOK_SECRET", valueFrom = data.aws_secretsmanager_secret.app["webhook-secret"].arn },
      { name = "CONSENT_FINGERPRINT_SECRET", valueFrom = data.aws_secretsmanager_secret.app["consent-fingerprint-secret"].arn },
      { name = "LEASE_SIGNING_PRIVATE_KEY", valueFrom = data.aws_secretsmanager_secret.app["lease-signing-private-key"].arn },
    ]

    logConfiguration = {
      logDriver = "awslogs"
      options = {
        awslogs-group         = aws_cloudwatch_log_group.app.name
        awslogs-region        = var.region
        awslogs-stream-prefix = "app"
      }
    }

    healthCheck = {
      command     = ["CMD-SHELL", "wget -qO- http://127.0.0.1:${var.app_port}/api/health || exit 1"]
      interval    = 30
      timeout     = 5
      retries     = 3
      startPeriod = 60
    }
  }])
}

resource "aws_ecs_service" "app" {
  name            = "daywalker-${var.environment}-app"
  cluster         = aws_ecs_cluster.main.id
  task_definition = aws_ecs_task_definition.app.arn
  desired_count   = var.app_desired_count
  launch_type     = "FARGATE"

  health_check_grace_period_seconds = 60
  enable_execute_command            = false

  network_configuration {
    subnets          = var.private_subnet_ids
    security_groups  = [aws_security_group.app.id]
    assign_public_ip = false
  }

  load_balancer {
    target_group_arn = var.target_group_arn
    container_name   = "app"
    container_port   = var.app_port
  }

  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }

  deployment_minimum_healthy_percent = 100
  deployment_maximum_percent         = 200

  lifecycle {
    ignore_changes = [desired_count]
  }
}

resource "aws_appautoscaling_target" "app" {
  max_capacity       = 10
  min_capacity       = var.app_desired_count
  resource_id        = "service/${aws_ecs_cluster.main.name}/${aws_ecs_service.app.name}"
  scalable_dimension = "ecs:service:DesiredCount"
  service_namespace  = "ecs"
}

resource "aws_appautoscaling_policy" "cpu" {
  name               = "daywalker-${var.environment}-cpu"
  policy_type        = "TargetTrackingScaling"
  resource_id        = aws_appautoscaling_target.app.resource_id
  scalable_dimension = aws_appautoscaling_target.app.scalable_dimension
  service_namespace  = aws_appautoscaling_target.app.service_namespace

  target_tracking_scaling_policy_configuration {
    target_value = 60

    predefined_metric_specification {
      predefined_metric_type = "ECSServiceAverageCPUUtilization"
    }
  }
}

# Adopt the outbound rules that an earlier apply already created on the app group. Without these,
# apply tries to create them again and fails with InvalidPermission.Duplicate. Remove this block once
# the rules are in state.
import {
  to = aws_security_group_rule.app_https_egress
  id = "${aws_security_group.app.id}_egress_tcp_443_443_0.0.0.0/0"
}

import {
  to = aws_security_group_rule.app_postgres_egress
  id = "${aws_security_group.app.id}_egress_tcp_5432_5432_10.20.0.0/16"
}

import {
  to = aws_security_group_rule.app_smtp_egress["587"]
  id = "${aws_security_group.app.id}_egress_tcp_587_587_0.0.0.0/0"
}

import {
  to = aws_security_group_rule.app_smtp_egress["465"]
  id = "${aws_security_group.app.id}_egress_tcp_465_465_0.0.0.0/0"
}
