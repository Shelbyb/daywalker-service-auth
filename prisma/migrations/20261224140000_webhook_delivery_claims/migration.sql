-- Lease for outbound webhook deliveries, so only one instance sends a delivery at a time.
ALTER TABLE "license_webhook_deliveries" ADD COLUMN "claimed_until" TIMESTAMP(3);
