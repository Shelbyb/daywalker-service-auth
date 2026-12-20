-- CreateTable
CREATE TABLE "consent_configs" (
    "id" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "scopeId" TEXT,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "text" TEXT NOT NULL DEFAULT 'We use a cookie to count unique visitors. Accept or decline below.',
    "fingerprintEnabled" BOOLEAN NOT NULL DEFAULT false,
    "disabledRegions" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "consent_configs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "consent_configs_scope_scopeId_key" ON "consent_configs"("scope", "scopeId");

