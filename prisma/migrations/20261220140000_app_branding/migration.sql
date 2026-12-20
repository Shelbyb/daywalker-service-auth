-- CreateTable
CREATE TABLE "app_branding" (
    "id" TEXT NOT NULL,
    "applicationId" TEXT NOT NULL,
    "displayName" TEXT,
    "primaryColor" TEXT,
    "accentColor" TEXT,
    "logoUrl" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "app_branding_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "app_branding_applicationId_key" ON "app_branding"("applicationId");

-- AddForeignKey
ALTER TABLE "app_branding" ADD CONSTRAINT "app_branding_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

