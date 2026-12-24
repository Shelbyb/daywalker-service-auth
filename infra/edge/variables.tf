variable "environment" {
  description = "Environment name: staging or production. Used in names and tags."
  type        = string

  validation {
    condition     = contains(["staging", "production"], var.environment)
    error_message = "environment must be staging or production."
  }
}

variable "region" {
  description = "Region for the load balancer, VPC and secrets. CloudFront certificates are always us-east-1."
  type        = string
  default     = "us-east-1"
}

variable "vpc_id" {
  description = "VPC that holds the load balancer."
  type        = string
}

variable "public_subnet_ids" {
  description = "Public subnets for the load balancer (at least two, in different AZs)."
  type        = list(string)
}

variable "platform_domain" {
  description = "Platform host, e.g. auth.daywalker.dev."
  type        = string
}

variable "hosted_base_domain" {
  description = "Base domain for generated hosted pages, e.g. daywalker.host. Served as *.<base>. Leave empty to skip the hosted-page wildcard (production uses this)."
  type        = string
  default     = ""
}

variable "service_hosted_base_domain" {
  description = "Base domain for generated service addresses, e.g. playground.daywalker.host. Served as *.<base> (a second wildcard under the hosted zone). Leave empty to skip it."
  type        = string
  default     = ""
}

variable "platform_zone_id" {
  description = "Route 53 hosted zone ID for the platform domain."
  type        = string
}

variable "hosted_zone_id" {
  description = "Route 53 hosted zone ID for the hosted base domain. Empty when hosted_base_domain is empty."
  type        = string
  default     = ""
}

locals {
  hosted_enabled         = var.hosted_base_domain != ""
  service_hosted_enabled = var.service_hosted_base_domain != ""
  hosted_names = concat(
    local.hosted_enabled ? ["*.${var.hosted_base_domain}"] : [],
    local.service_hosted_enabled ? ["*.${var.service_hosted_base_domain}"] : [],
  )
}

variable "origin_hostname" {
  description = "Name the load balancer answers to for CloudFront (its TLS certificate covers this name)."
  type        = string
}

variable "edge_header_name" {
  description = "Header CloudFront adds to every origin request. The app reads the same name (EDGE_SECRET_HEADER)."
  type        = string
  default     = "x-daywalker-edge"
}

variable "edge_rotation_id" {
  description = "Change this value to generate a new edge secret. The previous secret must be passed in edge_secret_previous first."
  type        = string
  default     = "1"
}

variable "edge_secret_previous" {
  description = "Previous edge secret, still accepted during rotation. Empty uses a generated placeholder so EDGE_SECRET_PREVIOUS is never empty. Sensitive; pass with TF_VAR_edge_secret_previous."
  type        = string
  default     = ""
  sensitive   = true
}

variable "app_target_port" {
  description = "Port the application listens on inside the container."
  type        = number
  default     = 3000
}

variable "health_check_path" {
  description = "Path the load balancer uses to check the application."
  type        = string
  default     = "/api/health"
}

variable "alb_idle_timeout_seconds" {
  description = "Load balancer idle timeout."
  type        = number
  default     = 60
}

variable "price_class" {
  description = "CloudFront price class."
  type        = string
  default     = "PriceClass_100"
}
