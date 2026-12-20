-- CreateTable
CREATE TABLE "app_plans" (
    "id" TEXT NOT NULL,
    "uuid" UUID NOT NULL DEFAULT uuid_generate_v7(),
    "applicationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "currency" TEXT NOT NULL DEFAULT 'usd',
    "monthlyPriceCents" INTEGER NOT NULL DEFAULT 0,
    "annualPriceCents" INTEGER,
    "trialDays" INTEGER NOT NULL DEFAULT 0,
    "monthlyRequests" INTEGER,
    "requestsPerHour" INTEGER,
    "monthlyUniqueUsers" INTEGER,
    "features" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "status" "TokenStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "app_plans_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "app_plans_uuid_key" ON "app_plans"("uuid");

-- CreateIndex
CREATE INDEX "app_plans_applicationId_idx" ON "app_plans"("applicationId");

-- AddForeignKey
ALTER TABLE "app_plans" ADD CONSTRAINT "app_plans_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

