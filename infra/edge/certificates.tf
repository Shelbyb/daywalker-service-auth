# Certificate for the load balancer, covering the name CloudFront connects to.
resource "aws_acm_certificate" "origin" {
  domain_name       = var.origin_hostname
  validation_method = "DNS"

  lifecycle {
    create_before_destroy = true
  }
}

resource "aws_route53_record" "origin_validation" {
  # Keys are the known domain names, so the plan does not depend on apply-time values.
  for_each = toset([var.origin_hostname])

  zone_id = var.platform_zone_id
  name = one([
    for dvo in aws_acm_certificate.origin.domain_validation_options : dvo.resource_record_name if dvo.domain_name == each.key
  ])
  type = one([
    for dvo in aws_acm_certificate.origin.domain_validation_options : dvo.resource_record_type if dvo.domain_name == each.key
  ])
  records = [one([
    for dvo in aws_acm_certificate.origin.domain_validation_options : dvo.resource_record_value if dvo.domain_name == each.key
  ])]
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
  subject_alternative_names = local.hosted_names
  validation_method         = "DNS"

  lifecycle {
    create_before_destroy = true
  }
}

locals {
  # One validation record per certificate name, keyed by the name (known at plan time).
  cloudfront_validation = merge(
    { platform = { domain = var.platform_domain, zone = var.platform_zone_id } },
    local.hosted_enabled ? { hosted = { domain = "*.${var.hosted_base_domain}", zone = var.hosted_zone_id } } : {},
    local.service_hosted_enabled ? { service_hosted = { domain = "*.${var.service_hosted_base_domain}", zone = var.hosted_zone_id } } : {}
  )
}

resource "aws_route53_record" "cloudfront_validation" {
  for_each = local.cloudfront_validation

  zone_id = each.value.zone
  name = one([
    for dvo in aws_acm_certificate.cloudfront.domain_validation_options : dvo.resource_record_name if dvo.domain_name == each.value.domain
  ])
  type = one([
    for dvo in aws_acm_certificate.cloudfront.domain_validation_options : dvo.resource_record_type if dvo.domain_name == each.value.domain
  ])
  records = [one([
    for dvo in aws_acm_certificate.cloudfront.domain_validation_options : dvo.resource_record_value if dvo.domain_name == each.value.domain
  ])]
  ttl             = 60
  allow_overwrite = true
}

resource "aws_acm_certificate_validation" "cloudfront" {
  provider                = aws.us_east_1
  certificate_arn         = aws_acm_certificate.cloudfront.arn
  validation_record_fqdns = [for r in aws_route53_record.cloudfront_validation : r.fqdn]
}
