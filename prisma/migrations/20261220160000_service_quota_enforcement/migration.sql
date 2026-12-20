-- AlterTable
ALTER TABLE "services" ADD COLUMN     "applicationId" TEXT;

-- AlterTable
ALTER TABLE "token_usage_logs" ADD COLUMN     "callerKeyId" TEXT;

-- CreateIndex
CREATE INDEX "services_applicationId_idx" ON "services"("applicationId");

-- AddForeignKey
ALTER TABLE "services" ADD CONSTRAINT "services_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "applications"("id") ON DELETE SET NULL ON UPDATE CASCADE;

