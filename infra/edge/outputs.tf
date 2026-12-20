output "cloudfront_domain_name" {
  description = "CloudFront distribution domain. Customer domains CNAME to this distribution's own domain, not to this value."
  value       = aws_cloudfront_distribution.platform.domain_name
}

output "load_balancer_dns_name" {
  description = "Load balancer DNS name. Not public: the security group admits only CloudFront."
  value       = aws_lb.origin.dns_name
}

output "target_group_arn" {
  description = "Target group the ECS service registers with."
  value       = aws_lb_target_group.app.arn
}

output "load_balancer_security_group_id" {
  description = "Security group for the load balancer."
  value       = aws_security_group.alb.id
}

output "edge_secret_arn" {
  description = "Secrets Manager secret holding the edge header name and secret. The app reads it as EDGE_SECRET."
  value       = aws_secretsmanager_secret.edge.arn
}

output "edge_header_name" {
  description = "Header name CloudFront adds and the load balancer checks."
  value       = var.edge_header_name
}
