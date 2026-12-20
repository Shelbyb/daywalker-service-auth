-- CreateTable
CREATE TABLE "origin_check_events" (
    "id" TEXT NOT NULL,
    "occurredAt" TIMESTAMPTZ(3) NOT NULL,
    "surface" TEXT NOT NULL,
    "outcome" TEXT NOT NULL,
    "failedChecks" TEXT NOT NULL DEFAULT '',
    "claimedHost" TEXT,
    "claimedIp" TEXT,
    "verifiedIp" TEXT,
    "applicationId" TEXT,
    "path" TEXT NOT NULL,

    CONSTRAINT "origin_check_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "origin_check_events_occurredAt_idx" ON "origin_check_events"("occurredAt");

-- CreateIndex
CREATE INDEX "origin_check_events_surface_occurredAt_idx" ON "origin_check_events"("surface", "occurredAt");
