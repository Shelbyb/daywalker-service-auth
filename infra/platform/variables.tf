variable "environment" {
  description = "staging or production."
  type        = string

  validation {
    condition     = contains(["staging", "production"], var.environment)
    error_message = "environment must be staging or production."
  }
}

variable "region" {
  type    = string
  default = "us-east-1"
}

# Outputs of infra/network, copied in at apply time.
variable "vpc_id" {
  type = string
}

variable "private_subnet_ids" {
  type = list(string)
}

variable "vpc_cidr" {
  description = "VPC CIDR, so RDS accepts only connections from inside the VPC."
  type        = string
}

# Outputs of infra/edge.
variable "target_group_arn" {
  description = "Load balancer target group from infra/edge."
  type        = string
}

variable "load_balancer_security_group_id" {
  description = "Load balancer security group from infra/edge. Only it may reach the app port."
  type        = string
}

variable "edge_secret_arn" {
  description = "Secrets Manager ARN for the edge secret from infra/edge."
  type        = string
}

variable "task_role_arn" {
  description = "IAM role the app runs as. Created outside this stack and passed in at apply time, so no role ARN is committed."
  type        = string
}

variable "app_public_url" {
  description = "Public https URL of the app, e.g. https://auth.daywalker.dev. Set as NEXT_PUBLIC_APP_URL and APP_URL; the app refuses to boot in production without one."
  type        = string

  validation {
    condition     = can(regex("^https://[^/]+$", var.app_public_url))
    error_message = "app_public_url must be an https origin with no path, e.g. https://auth.daywalker.dev."
  }
}

variable "image_tag_mutability" {
  type    = string
  default = "IMMUTABLE"
}

variable "app_port" {
  type    = number
  default = 3000
}

variable "app_cpu" {
  description = "Fargate CPU units per task (1024 = 1 vCPU)."
  type        = number
  default     = 1024
}

variable "app_memory" {
  description = "Fargate memory in MiB per task."
  type        = number
  default     = 2048
}

variable "app_desired_count" {
  type    = number
  default = 2
}

variable "app_image" {
  description = "Container image URI, including tag. Set by the deploy pipeline, e.g. <account>.dkr.ecr.<region>.amazonaws.com/daywalker-<env>:<git-sha>."
  type        = string
}

variable "db_instance_class" {
  type    = string
  default = "db.t4g.medium"
}

variable "db_allocated_storage" {
  type    = number
  default = 50
}

variable "db_max_allocated_storage" {
  type    = number
  default = 200
}

variable "db_backup_retention_days" {
  type    = number
  default = 7
}

variable "db_multi_az" {
  type    = bool
  default = false
}

variable "log_retention_days" {
  type    = number
  default = 30
}
