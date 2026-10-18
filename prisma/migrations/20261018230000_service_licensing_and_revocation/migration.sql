-- CreateEnum
CREATE TYPE "ServiceStatus" AS ENUM ('ACTIVE', 'SUSPENDED', 'REVOKED');

-- AlterTable
ALTER TABLE "services" ADD COLUMN "service_secret" TEXT,
ADD COLUMN "status" "ServiceStatus" NOT NULL DEFAULT 'ACTIVE',
ADD COLUMN "revoked_at" TIMESTAMP(3),
ADD COLUMN "revoked_reason" TEXT;

-- CreateTable
CREATE TABLE "revoked_domains" (
    "id" TEXT NOT NULL,
    "domain" TEXT NOT NULL,
    "reason" TEXT,
    "revoked_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_by" TEXT,

    CONSTRAINT "revoked_domains_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "revoked_domains_domain_key" ON "revoked_domains"("domain");
