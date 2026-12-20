-- AlterTable
ALTER TABLE "applications" ADD COLUMN "hostedSlug" TEXT,
ADD COLUMN "customDomain" TEXT,
ADD COLUMN "customDomainStatus" TEXT,
ADD COLUMN "customDomainToken" TEXT;

-- AlterTable
ALTER TABLE "tiers" ADD COLUMN "customDomains" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE UNIQUE INDEX "applications_hostedSlug_key" ON "applications"("hostedSlug");

-- CreateIndex
CREATE UNIQUE INDEX "applications_customDomain_key" ON "applications"("customDomain");
