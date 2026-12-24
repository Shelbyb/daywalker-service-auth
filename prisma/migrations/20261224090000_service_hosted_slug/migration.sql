-- AlterTable
ALTER TABLE "services" ADD COLUMN "hostedSlug" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "services_hostedSlug_key" ON "services"("hostedSlug");
