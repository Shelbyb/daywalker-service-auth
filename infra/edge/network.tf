data "aws_ec2_managed_prefix_list" "cloudfront_origin_facing" {
  name = "com.amazonaws.global.cloudfront.origin-facing"
}

# The load balancer accepts traffic only from CloudFront's origin-facing addresses, on 443.
resource "aws_security_group" "alb" {
  name        = "${local.name}-edge-alb"
  description = "Load balancer for CloudFront origins only"
  vpc_id      = var.vpc_id

  ingress {
    description     = "HTTPS from CloudFront"
    from_port       = 443
    to_port         = 443
    protocol        = "tcp"
    prefix_list_ids = [data.aws_ec2_managed_prefix_list.cloudfront_origin_facing.id]
  }

  egress {
    description = "To application targets"
    from_port   = var.app_target_port
    to_port     = var.app_target_port
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }
}
