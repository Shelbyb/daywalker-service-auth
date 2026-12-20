-- CreateTable
CREATE TABLE "client_bearer_tokens" (
    "id" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "credentialId" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "client_bearer_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "client_bearer_tokens_tokenHash_key" ON "client_bearer_tokens"("tokenHash");

-- CreateIndex
CREATE INDEX "client_bearer_tokens_credentialId_idx" ON "client_bearer_tokens"("credentialId");

-- AddForeignKey
ALTER TABLE "client_bearer_tokens" ADD CONSTRAINT "client_bearer_tokens_credentialId_fkey" FOREIGN KEY ("credentialId") REFERENCES "client_credentials"("id") ON DELETE CASCADE ON UPDATE CASCADE;
