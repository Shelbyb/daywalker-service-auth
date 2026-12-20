# Certificate for the load balancer, covering the name CloudFront connects to.
resource "aws_acm_certificate" "origin" {
  domain_name       = var.origin_hostname
  validation_method = "DNS"

  lifecycle {
    create_before_destroy = true
  }
}

resource "aws_route53_record" "origin_validation" {
  for_each = {
    for dvo in aws_acm_certificate.origin.domain_validation_options : dvo.domain_name => dvo
  }

  zone_id         = var.platform_zone_id
  name            = each.value.resource_record_name
  type            = each.value.resource_record_type
  records         = [each.value.resource_record_value]
  ttl             = 60
  allow_overwrite = true
}

resource "aws_acm_certificate_validation" "origin" {
  certificate_arn         = aws_acm_certificate.origin.arn
  validation_record_fqdns = [for r in aws_route53_record.origin_validation : r.fqdn]
}

# CloudFront certificate: the platform host and every hosted subdomain, in us-east-1.
resource "aws_acm_certificate" "cloudfront" {
  provider                  = aws.us_east_1
  domain_name               = var.platform_domain
  subject_alternative_names = ["*.${var.hosted_base_domain}"]
  validation_method         = "DNS"

  lifecycle {
    create_before_destroy = true
  }
}

locals {
  # The two names share validation records when they are the same name, so de-duplicate by name.
  cloudfront_validation = {
    for dvo in aws_acm_certificate.cloudfront.domain_validation_options : dvo.resource_record_name => {
      name  = dvo.resource_record_name
      type  = dvo.resource_record_type
      value = dvo.resource_record_value
      zone  = endswith(dvo.domain_name, var.hosted_base_domain) ? var.hosted_zone_id : var.platform_zone_id
    }
  }
}

resource "aws_route53_record" "cloudfront_validation" {
  for_each = local.cloudfront_validation

  zone_id         = each.value.zone
  name            = each.value.name
  type            = each.value.type
  records         = [each.value.value]
  ttl             = 60
  allow_overwrite = true
}

resource "aws_acm_certificate_validation" "cloudfront" {
  provider                = aws.us_east_1
  certificate_arn         = aws_acm_certificate.cloudfront.arn
  validation_record_fqdns = [for r in aws_route53_record.cloudfront_validation : r.fqdn]
}
