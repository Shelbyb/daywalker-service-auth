import { test, describe, before } from "node:test";
import assert from "node:assert";
import { dataStore } from "../lib/data-store";

describe("Tier & Service Lifecycles, Soft Deletes & Stripe Settings", () => {
  let createdServiceId: string;
  let createdTierId: string;

  before(async () => {
    // Create an active test service
    const svc = await dataStore.createService({
      name: "Lifecycle Test Service",
      slug: `lifecycle-svc-${Date.now()}`,
      rateLimitPerMinute: 60,
      rateLimitPerHour: 1000,
      isActive: true,
      status: "ACTIVE",
    });
    createdServiceId = svc.id;

    // Create an active test tier
    const tier = await dataStore.createTier({
      name: "Lifecycle Test Tier",
      slug: `lifecycle-tier-${Date.now()}`,
      price: 49.0,
      billingFrequency: "MONTHLY",
      isActive: true,
      status: "ACTIVE",
      serviceIds: [createdServiceId],
    });
    createdTierId = tier.id;
  });

  test("should sort tiers by price and status, and filter archived items by default", async () => {
    // Create an archived tier
    const archivedTier = await dataStore.createTier({
      name: "Archived Tier Sample",
      slug: `archived-tier-${Date.now()}`,
      price: 199.0,
      status: "ARCHIVED",
    });

    // Default list should exclude archived
    const defaultList = await dataStore.listTiers({ includeArchived: false });
    assert.strictEqual(
      defaultList.some((t) => t.id === archivedTier.id),
      false,
      "Archived tier should not be in default list"
    );

    // Explicitly requested archived list
    const archivedList = await dataStore.listTiers({ status: "ARCHIVED" });
    assert.strictEqual(
      archivedList.some((t) => t.id === archivedTier.id),
      true,
      "Archived tier should be in archived list"
    );

    // Sorted by price ascending
    const sortedByPrice = await dataStore.listTiers({ sortBy: "price", sortOrder: "asc" });
    for (let i = 0; i < sortedByPrice.length - 1; i++) {
      assert.ok(
        sortedByPrice[i].price <= sortedByPrice[i + 1].price,
        "Tiers should be sorted by price ascending"
      );
    }
  });

  test("should prevent deactivated services from being added to new tiers or updated", async () => {
    // Deactivate service
    const deactivatedSvc = await dataStore.createService({
      name: "Deactivated Service Sample",
      slug: `deact-svc-${Date.now()}`,
      isActive: false,
      status: "INACTIVE",
    });

    // Attempt to add deactivated service to a new tier should throw Error
    await assert.rejects(
      async () => {
        await dataStore.createTier({
          name: "Invalid Tier with Deactivated Service",
          slug: `invalid-tier-${Date.now()}`,
          serviceIds: [deactivatedSvc.id],
        });
      },
      /Deactivated service .* cannot be added/
    );

    // Attempt to update deactivated service without reactivating should throw Error
    await assert.rejects(
      async () => {
        await dataStore.updateService(deactivatedSvc.id, {
          description: "New description without reactivation",
        });
      },
      /Deactivated services cannot be updated/
    );

    // Updating while reactivating should succeed
    const reactivated = await dataStore.updateService(deactivatedSvc.id, {
      isActive: true,
      status: "ACTIVE",
      description: "Reactivated successfully",
    });
    assert.strictEqual(reactivated?.isActive, true);
    assert.strictEqual(reactivated?.status, "ACTIVE");
  });

  test("should perform soft-deletes and never return deleted records in queries", async () => {
    // Create token
    const user = await dataStore.createUser({
      email: `soft_delete_${Date.now()}@test.com`,
      password: "SoftDeleteTest123!",
    });
    assert.ok(user, "Test user should be created");

    const token = await dataStore.createToken({
      name: "Temporary Token For Deletion",
      keyPrefix: "srv_live_temp",
      tokenHash: "temp_hash_" + Date.now(),
      userId: user.id,
      serviceId: createdServiceId,
    });

    assert.ok(token, "Token should be created");

    // Soft-delete token
    const revoked = await dataStore.revokeToken(token.id);
    assert.strictEqual(revoked, true, "Revocation should succeed");

    // Verify token is excluded from active token queries
    const tokenQuery = await dataStore.getTokenById(token.id);
    assert.strictEqual(tokenQuery, null, "Deleted token should not be returned by getTokenById");

    const userTokens = await dataStore.listTokens(user.id);
    assert.strictEqual(
      userTokens.some((t) => t.id === token.id),
      false,
      "Deleted token should be excluded from listTokens"
    );
  });

  test("should store and retrieve encrypted Stripe gateway settings securely", async () => {
    const testSecretKey = "sk_test_51MockEncryptionVerificationSecretKey2026";
    await dataStore.setSetting("stripe_secret_key", testSecretKey, {
      isEncrypted: true,
      description: "Test Stripe Secret Key",
    });

    const retrievedKey = await dataStore.getSetting("stripe_secret_key");
    assert.strictEqual(
      retrievedKey,
      testSecretKey,
      "Decrypted retrieved key should match input plaintext"
    );

    const allSettings = await dataStore.getAllSettings();
    assert.strictEqual(allSettings["stripe_secret_key"]?.value, testSecretKey);
    assert.strictEqual(allSettings["stripe_secret_key"]?.isEncrypted, true);
  });
});
