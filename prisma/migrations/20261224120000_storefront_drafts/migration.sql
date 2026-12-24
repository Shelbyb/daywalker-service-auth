-- CreateTable
CREATE TABLE "storefront_drafts" (
    "applicationId" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "primaryColor" TEXT,
    "accentColor" TEXT,
    "logoUrl" TEXT,
    "logoBlurDataUrl" TEXT,
    "features" JSONB NOT NULL DEFAULT '[]',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "storefront_drafts_pkey" PRIMARY KEY ("applicationId")
);

-- AddForeignKey
ALTER TABLE "storefront_drafts" ADD CONSTRAINT "storefront_drafts_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;
