-- CreateEnum
CREATE TYPE "SigningKeyStatus" AS ENUM ('ACTIVE', 'ROTATING', 'REVOKED');

-- CreateTable
CREATE TABLE "service_signing_keys" (
    "id" UUID NOT NULL,
    "service_id" TEXT NOT NULL,
    "key_id" TEXT NOT NULL,
    "public_key_jwk" JSONB NOT NULL,
    "algorithm" TEXT NOT NULL DEFAULT 'ed25519',
    "domain" TEXT NOT NULL,
    "status" "SigningKeyStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_at" TIMESTAMP(3),

    CONSTRAINT "service_signing_keys_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "service_signing_keys_service_id_key_id_status_idx" ON "service_signing_keys"("service_id", "key_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "service_signing_keys_service_id_key_id_key" ON "service_signing_keys"("service_id", "key_id");

-- AddForeignKey
ALTER TABLE "service_signing_keys" ADD CONSTRAINT "service_signing_keys_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "services"("id") ON DELETE CASCADE ON UPDATE CASCADE;
