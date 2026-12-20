output "vpc_id" {
  value = aws_vpc.main.id
}

output "public_subnet_ids" {
  description = "For the load balancer."
  value       = aws_subnet.public[*].id
}

output "private_subnet_ids" {
  description = "For ECS tasks and RDS."
  value       = aws_subnet.private[*].id
}

output "vpc_cidr" {
  value = var.vpc_cidr
}
