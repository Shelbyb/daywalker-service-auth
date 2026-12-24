-- Redesign of the license schema: channel, key kind, license status and device status are enums; lookup indexes added.
-- The license tables held no data when this was written. Drops are IF EXISTS so the migration is safe on any state.

DROP TABLE IF EXISTS "license_audit_events" CASCADE;
DROP TABLE IF EXISTS "license_inbound_webhook_events" CASCADE;
DROP TABLE IF EXISTS "license_webhook_deliveries" CASCADE;
DROP TABLE IF EXISTS "license_webhook_endpoints" CASCADE;
DROP TABLE IF EXISTS "license_refresh_tokens" CASCADE;
DROP TABLE IF EXISTS "license_keys" CASCADE;
DROP TABLE IF EXISTS "license_devices" CASCADE;
DROP TABLE IF EXISTS "licenses" CASCADE;
DROP TABLE IF EXISTS "license_customers" CASCADE;
DROP TABLE IF EXISTS "license_api_keys" CASCADE;
DROP TABLE IF EXISTS "license_products" CASCADE;
DROP TABLE IF EXISTS "license_accounts" CASCADE;
DROP TYPE IF EXISTS "LicenseChannel";
DROP TYPE IF EXISTS "LicenseApiKeyKind";
DROP TYPE IF EXISTS "LicenseStatus";
DROP TYPE IF EXISTS "LicenseDeviceStatus";

-- CreateEnum
CREATE TYPE "LicenseChannel" AS ENUM ('web', 'desktop', 'both');

-- CreateEnum
CREATE TYPE "LicenseApiKeyKind" AS ENUM ('secret', 'publishable');

-- CreateEnum
CREATE TYPE "LicenseStatus" AS ENUM ('active', 'past_due', 'canceled', 'revoked');

-- CreateEnum
CREATE TYPE "LicenseDeviceStatus" AS ENUM ('active', 'deactivated');

-- CreateTable
CREATE TABLE "license_accounts" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "license_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "license_products" (
    "id" TEXT NOT NULL,
    "account_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "channels" "LicenseChannel" NOT NULL,
    "desktop_entitlement_ttl" INTEGER NOT NULL DEFAULT 86400,
    "web_entitlement_ttl" INTEGER NOT NULL DEFAULT 900,
    "past_due_grace" INTEGER NOT NULL DEFAULT 259200,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "license_products_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "license_api_keys" (
    "id" TEXT NOT NULL,
    "account_id" TEXT NOT NULL,
    "kind" "LicenseApiKeyKind" NOT NULL,
    "product_id" TEXT,
    "key_hash" TEXT NOT NULL,
    "last_four" TEXT NOT NULL,
    "revoked_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "license_api_keys_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "license_customers" (
    "id" TEXT NOT NULL,
    "account_id" TEXT NOT NULL,
    "external_id" TEXT NOT NULL,
    "email" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "license_customers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "licenses" (
    "id" TEXT NOT NULL,
    "account_id" TEXT NOT NULL,
    "product_id" TEXT NOT NULL,
    "customer_id" TEXT NOT NULL,
    "external_subscription_id" TEXT,
    "plan" TEXT NOT NULL,
    "features" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "seats" INTEGER NOT NULL,
    "status" "LicenseStatus" NOT NULL,
    "current_period_end" TIMESTAMP(3) NOT NULL,
    "entitlement_epoch" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "licenses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "license_keys" (
    "id" TEXT NOT NULL,
    "license_id" TEXT NOT NULL,
    "key_hash" TEXT NOT NULL,
    "last_four" TEXT NOT NULL,
    "revoked_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "license_keys_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "license_devices" (
    "id" TEXT NOT NULL,
    "license_id" TEXT NOT NULL,
    "install_id" TEXT NOT NULL,
    "label" TEXT,
    "platform" TEXT,
    "app_version" TEXT,
    "status" "LicenseDeviceStatus" NOT NULL,
    "last_seen_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "license_devices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "license_refresh_tokens" (
    "id" TEXT NOT NULL,
    "license_id" TEXT NOT NULL,
    "device_id" TEXT NOT NULL,
    "family_id" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "revoked_at" TIMESTAMP(3),
    "replaced_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "license_refresh_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "license_audit_events" (
    "id" TEXT NOT NULL,
    "account_id" TEXT NOT NULL,
    "license_id" TEXT,
    "device_id" TEXT,
    "type" TEXT NOT NULL,
    "ip" TEXT,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "license_audit_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "license_webhook_endpoints" (
    "id" TEXT NOT NULL,
    "account_id" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "secret_enc" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "license_webhook_endpoints_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "license_inbound_webhook_events" (
    "id" TEXT NOT NULL,
    "account_id" TEXT NOT NULL,
    "event_id" TEXT NOT NULL,
    "received_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "license_inbound_webhook_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "license_webhook_deliveries" (
    "id" TEXT NOT NULL,
    "endpoint_id" TEXT NOT NULL,
    "event_id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "next_attempt_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "delivered_at" TIMESTAMP(3),
    "last_error" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "license_webhook_deliveries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "license_products_account_id_idx" ON "license_products"("account_id");

-- CreateIndex
CREATE UNIQUE INDEX "license_api_keys_key_hash_key" ON "license_api_keys"("key_hash");

-- CreateIndex
CREATE INDEX "license_api_keys_account_id_idx" ON "license_api_keys"("account_id");

-- CreateIndex
CREATE UNIQUE INDEX "license_customers_account_id_external_id_key" ON "license_customers"("account_id", "external_id");

-- CreateIndex
CREATE INDEX "licenses_account_id_status_idx" ON "licenses"("account_id", "status");

-- CreateIndex
CREATE INDEX "licenses_customer_id_idx" ON "licenses"("customer_id");

-- CreateIndex
CREATE UNIQUE INDEX "licenses_account_id_product_id_customer_id_key" ON "licenses"("account_id", "product_id", "customer_id");

-- CreateIndex
CREATE UNIQUE INDEX "license_keys_key_hash_key" ON "license_keys"("key_hash");

-- CreateIndex
CREATE INDEX "license_keys_license_id_idx" ON "license_keys"("license_id");

-- CreateIndex
CREATE UNIQUE INDEX "license_devices_license_id_install_id_key" ON "license_devices"("license_id", "install_id");

-- CreateIndex
CREATE INDEX "license_refresh_tokens_family_id_idx" ON "license_refresh_tokens"("family_id");

-- CreateIndex
CREATE INDEX "license_refresh_tokens_license_id_idx" ON "license_refresh_tokens"("license_id");

-- CreateIndex
CREATE INDEX "license_audit_events_account_id_created_at_idx" ON "license_audit_events"("account_id", "created_at");

-- CreateIndex
CREATE INDEX "license_webhook_endpoints_account_id_idx" ON "license_webhook_endpoints"("account_id");

-- CreateIndex
CREATE UNIQUE INDEX "license_inbound_webhook_events_account_id_event_id_key" ON "license_inbound_webhook_events"("account_id", "event_id");

-- CreateIndex
CREATE INDEX "license_webhook_deliveries_delivered_at_next_attempt_at_idx" ON "license_webhook_deliveries"("delivered_at", "next_attempt_at");

-- AddForeignKey
ALTER TABLE "license_products" ADD CONSTRAINT "license_products_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "license_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "license_api_keys" ADD CONSTRAINT "license_api_keys_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "license_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "license_api_keys" ADD CONSTRAINT "license_api_keys_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "license_products"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "license_customers" ADD CONSTRAINT "license_customers_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "license_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "licenses" ADD CONSTRAINT "licenses_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "license_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "licenses" ADD CONSTRAINT "licenses_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "license_products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "licenses" ADD CONSTRAINT "licenses_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "license_customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "license_keys" ADD CONSTRAINT "license_keys_license_id_fkey" FOREIGN KEY ("license_id") REFERENCES "licenses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "license_devices" ADD CONSTRAINT "license_devices_license_id_fkey" FOREIGN KEY ("license_id") REFERENCES "licenses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "license_refresh_tokens" ADD CONSTRAINT "license_refresh_tokens_license_id_fkey" FOREIGN KEY ("license_id") REFERENCES "licenses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "license_refresh_tokens" ADD CONSTRAINT "license_refresh_tokens_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "license_devices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "license_audit_events" ADD CONSTRAINT "license_audit_events_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "license_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "license_webhook_endpoints" ADD CONSTRAINT "license_webhook_endpoints_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "license_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "license_inbound_webhook_events" ADD CONSTRAINT "license_inbound_webhook_events_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "license_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "license_webhook_deliveries" ADD CONSTRAINT "license_webhook_deliveries_endpoint_id_fkey" FOREIGN KEY ("endpoint_id") REFERENCES "license_webhook_endpoints"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
