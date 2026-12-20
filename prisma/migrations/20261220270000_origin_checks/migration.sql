-- AlterTable
ALTER TABLE "applications" ADD COLUMN "enforceOrigin" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "origin_check_daily" (
    "id" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "surface" TEXT NOT NULL,
    "outcome" TEXT NOT NULL,
    "reason" TEXT NOT NULL DEFAULT '',
    "count" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "origin_check_daily_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "origin_check_daily_day_surface_outcome_reason_key" ON "origin_check_daily"("day", "surface", "outcome", "reason");
