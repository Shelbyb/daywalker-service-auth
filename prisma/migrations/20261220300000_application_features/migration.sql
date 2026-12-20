-- CreateTable
CREATE TABLE "application_features" (
    "id" TEXT NOT NULL,
    "applicationId" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "key" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "application_features_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "application_features_applicationId_sortOrder_idx" ON "application_features"("applicationId", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "application_features_applicationId_key_key" ON "application_features"("applicationId", "key");

-- AddForeignKey
ALTER TABLE "application_features" ADD CONSTRAINT "application_features_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;
