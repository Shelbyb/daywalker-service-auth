-- CreateIndex
CREATE INDEX "api_tokens_serviceId_idx" ON "api_tokens"("serviceId");

-- CreateIndex
CREATE INDEX "app_subscriptions_planId_idx" ON "app_subscriptions"("planId");

-- CreateIndex
CREATE INDEX "client_credentials_applicationId_idx" ON "client_credentials"("applicationId");

-- CreateIndex
CREATE INDEX "license_api_keys_product_id_idx" ON "license_api_keys"("product_id");

-- CreateIndex
CREATE INDEX "license_inbound_webhook_events_account_id_received_at_idx" ON "license_inbound_webhook_events"("account_id", "received_at");

-- CreateIndex
CREATE INDEX "license_refresh_tokens_device_id_idx" ON "license_refresh_tokens"("device_id");

-- CreateIndex
CREATE INDEX "license_webhook_deliveries_endpoint_id_created_at_idx" ON "license_webhook_deliveries"("endpoint_id", "created_at");

-- CreateIndex
CREATE INDEX "licenses_product_id_idx" ON "licenses"("product_id");

-- CreateIndex
CREATE INDEX "user_entitlements_serviceId_idx" ON "user_entitlements"("serviceId");

-- CreateIndex
CREATE INDEX "users_tierId_idx" ON "users"("tierId");

