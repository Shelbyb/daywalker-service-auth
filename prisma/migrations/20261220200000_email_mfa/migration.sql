-- AlterTable
ALTER TABLE "users" ADD COLUMN     "emailMfaEnabled" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "email_mfa_codes" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "email_mfa_codes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "email_mfa_codes_userId_createdAt_idx" ON "email_mfa_codes"("userId", "createdAt");

-- AddForeignKey
ALTER TABLE "email_mfa_codes" ADD CONSTRAINT "email_mfa_codes_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

