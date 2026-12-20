-- AlterTable
ALTER TABLE "app_subscriptions" ADD COLUMN     "stripeSubscriptionId" TEXT;

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "stripeConnectAccountId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "app_subscriptions_stripeSubscriptionId_key" ON "app_subscriptions"("stripeSubscriptionId");

-- CreateIndex
CREATE UNIQUE INDEX "users_stripeConnectAccountId_key" ON "users"("stripeConnectAccountId");

