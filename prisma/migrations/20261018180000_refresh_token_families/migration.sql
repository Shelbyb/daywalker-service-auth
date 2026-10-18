-- UUID v7 (RFC 9562): 48-bit unix-ms timestamp + random bits, time-sortable. PostgreSQL < 18 has no built-in uuidv7().
CREATE OR REPLACE FUNCTION uuid_generate_v7() RETURNS uuid AS $$
  SELECT encode(
    set_bit(
      set_bit(
        overlay(uuid_send(gen_random_uuid())
          placing substring(int8send(floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint) FROM 3)
          FROM 1 FOR 6),
        52, 1),
      53, 1),
    'hex')::uuid;
$$ LANGUAGE sql VOLATILE;

-- AlterTable: stable UUID v7 per user (back-filled for existing rows)
ALTER TABLE "users" ADD COLUMN "uuid" UUID NOT NULL DEFAULT uuid_generate_v7();

-- CreateIndex
CREATE UNIQUE INDEX "users_uuid_key" ON "users"("uuid");

-- CreateTable
CREATE TABLE "refresh_token_families" (
    "id" TEXT NOT NULL,
    "tokenId" TEXT NOT NULL,
    "keyId" TEXT NOT NULL,
    "domain" TEXT NOT NULL,
    "scope" TEXT[],
    "currentJti" TEXT NOT NULL,
    "rotations" INTEGER NOT NULL DEFAULT 0,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "revokedReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastUsedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "refresh_token_families_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "refresh_token_families_tokenId_idx" ON "refresh_token_families"("tokenId");

-- CreateIndex
CREATE INDEX "refresh_token_families_expiresAt_idx" ON "refresh_token_families"("expiresAt");
