-- AlterTable
ALTER TABLE "service_signing_keys" ADD COLUMN "token_id" TEXT,
ADD COLUMN "instance_id" TEXT,
ADD COLUMN "expires_at" TIMESTAMP(3),
ADD COLUMN "last_used_at" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "service_signing_keys_token_id_domain_idx" ON "service_signing_keys"("token_id", "domain");

-- CreateIndex
CREATE INDEX "service_signing_keys_token_id_domain_instance_id_idx" ON "service_signing_keys"("token_id", "domain", "instance_id");

-- AddForeignKey
ALTER TABLE "service_signing_keys" ADD CONSTRAINT "service_signing_keys_token_id_fkey" FOREIGN KEY ("token_id") REFERENCES "api_tokens"("id") ON DELETE CASCADE ON UPDATE CASCADE;
