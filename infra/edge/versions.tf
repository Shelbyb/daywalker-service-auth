terraform {
  required_version = ">= 1.9.0"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.80"
    }
    random = {
      source  = "hashicorp/random"
      version = "~> 3.6"
    }
  }

  # Partial configuration: pass the per-environment backend with
  #   terraform init -backend-config=backend-<env>.hcl
  backend "s3" {}
}

provider "aws" {
  region = var.region

  default_tags {
    tags = {
      Project     = "daywalker"
      Environment = var.environment
      Stack       = "edge"
      ManagedBy   = "terraform"
    }
  }
}

# CloudFront certificates must be in us-east-1.
provider "aws" {
  alias  = "us_east_1"
  region = "us-east-1"

  default_tags {
    tags = {
      Project     = "daywalker"
      Environment = var.environment
      Stack       = "edge"
      ManagedBy   = "terraform"
    }
  }
}
