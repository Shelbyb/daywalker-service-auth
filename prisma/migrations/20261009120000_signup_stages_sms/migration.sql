-- CreateEnum
CREATE TYPE "ServiceStage" AS ENUM ('DRAFT', 'TESTING', 'LIVE');

-- AlterEnum
ALTER TYPE "AccountTokenType" ADD VALUE 'EMAIL_VERIFICATION';

-- AlterTable
ALTER TABLE "services" ADD COLUMN "stage" "ServiceStage" NOT NULL DEFAULT 'LIVE';

-- AlterTable
ALTER TABLE "users" ADD COLUMN "emailVerifiedAt" TIMESTAMP(3),
ADD COLUMN "phoneNumber" TEXT,
ADD COLUMN "phoneVerifiedAt" TIMESTAMP(3),
ADD COLUMN "smsMfaEnabled" BOOLEAN NOT NULL DEFAULT false;

-- Existing accounts predate email verification; treat them as verified so nobody is locked out.
UPDATE "users" SET "emailVerifiedAt" = "createdAt" WHERE "emailVerifiedAt" IS NULL;
