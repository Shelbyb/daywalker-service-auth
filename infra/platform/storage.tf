# Application logos. Objects under logos/ are public (the storefront and login pages show them);
# uploads go through presigned URLs issued by the app, so the bucket itself is not writable publicly.

resource "aws_s3_bucket" "logos" {
  bucket        = "daywalker-${var.environment}-logos-${data.aws_caller_identity.current.account_id}"
  force_destroy = var.environment != "production"
}

resource "aws_s3_bucket_ownership_controls" "logos" {
  bucket = aws_s3_bucket.logos.id

  rule {
    object_ownership = "BucketOwnerEnforced"
  }
}

# Public read for logo objects only. Everything else stays private.
resource "aws_s3_bucket_public_access_block" "logos" {
  bucket                  = aws_s3_bucket.logos.id
  block_public_acls       = true
  ignore_public_acls      = true
  block_public_policy     = false
  restrict_public_buckets = false
}

resource "aws_s3_bucket_policy" "logos_public_read" {
  bucket     = aws_s3_bucket.logos.id
  depends_on = [aws_s3_bucket_public_access_block.logos]

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Sid       = "PublicReadLogos"
      Effect    = "Allow"
      Principal = "*"
      Action    = "s3:GetObject"
      Resource  = "${aws_s3_bucket.logos.arn}/logos/*"
    }]
  })
}

resource "aws_s3_bucket_server_side_encryption_configuration" "logos" {
  bucket = aws_s3_bucket.logos.id

  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256"
    }
  }
}

# Browsers upload logos straight to S3 with the presigned URL.
resource "aws_s3_bucket_cors_configuration" "logos" {
  bucket = aws_s3_bucket.logos.id

  cors_rule {
    allowed_methods = ["PUT", "GET"]
    allowed_origins = [var.app_public_url]
    allowed_headers = ["*"]
    expose_headers  = ["ETag"]
    max_age_seconds = 3000
  }
}
