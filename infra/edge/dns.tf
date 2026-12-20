resource "aws_route53_record" "platform" {
  zone_id = var.platform_zone_id
  name    = var.platform_domain
  type    = "A"

  alias {
    name                   = aws_cloudfront_distribution.platform.domain_name
    zone_id                = aws_cloudfront_distribution.platform.hosted_zone_id
    evaluate_target_health = false
  }
}

resource "aws_route53_record" "hosted_wildcard" {
  zone_id = var.hosted_zone_id
  name    = "*.${var.hosted_base_domain}"
  type    = "A"

  alias {
    name                   = aws_cloudfront_distribution.platform.domain_name
    zone_id                = aws_cloudfront_distribution.platform.hosted_zone_id
    evaluate_target_health = false
  }
}
