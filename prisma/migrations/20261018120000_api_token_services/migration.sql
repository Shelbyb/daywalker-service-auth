-- CreateTable
CREATE TABLE "api_token_services" (
    "id" TEXT NOT NULL,
    "tokenId" TEXT NOT NULL,
    "serviceId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "api_token_services_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "api_token_services_serviceId_idx" ON "api_token_services"("serviceId");

-- CreateIndex
CREATE UNIQUE INDEX "api_token_services_tokenId_serviceId_key" ON "api_token_services"("tokenId", "serviceId");

-- AddForeignKey
ALTER TABLE "api_token_services" ADD CONSTRAINT "api_token_services_tokenId_fkey" FOREIGN KEY ("tokenId") REFERENCES "api_tokens"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "api_token_services" ADD CONSTRAINT "api_token_services_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "services"("id") ON DELETE CASCADE ON UPDATE CASCADE;
