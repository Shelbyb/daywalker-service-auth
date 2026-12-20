import { POST as adminSettingsRoute } from "@/app/api/v1/admin/settings/route";
import { setSecretsProvider, SECRET_NAMES } from "@/lib/secrets";
import { MemorySecrets } from "@/lib/secrets/memory";
import { test, describe, before } from "node:test";
import assert from "node:assert";
import { dataStore } from "../lib/data-store";
import { createTestSession } from "./helpers";

describe("Tier & Service Lifecycles, Soft Deletes & Stripe Settings", () => {
  let createdServiceId: string;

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
    await dataStore.createTier({
      name: "Lifecycle Test Tier",
      slug: `lifecycle-tier-${Date.now()}`,
      price: 49.0,
      billingFrequency: "MONTHLY",
      isActive: true,
      status: "ACTIVE",
      serviceIds: [createdServiceId],
    });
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

  test("stores the Stripe secret in Secrets Manager, never in the database", async () => {
    const secrets = new MemorySecrets();
    setSecretsProvider(secrets);
    try {
      const { token } = await createTestSession("ADMIN");
      const testSecretKey = "sk_test_51MockEncryptionVerificationSecretKey2026";
      // An older copy in the database must be removed when the key is saved
      await dataStore.setSetting("stripe_secret_key", "sk_test_legacy_copy_removed_on_save_0001", { isEncrypted: true });

      const res = await adminSettingsRoute(
        new Request("http://localhost/api/v1/admin/settings", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({ stripe_secret_key: testSecretKey }),
        })
      );
      assert.strictEqual(res.status, 200);
      assert.strictEqual(await secrets.getSecret(SECRET_NAMES.stripeSecretKey), testSecretKey);
      assert.strictEqual(await dataStore.getSetting("stripe_secret_key"), null, "legacy database copy must be removed");

      const all = await dataStore.getAllSettings();
      assert.strictEqual(all["stripe_secret_key_masked"]?.value, "sk_test...2026");
      assert.ok(
        !Object.values(all).some((setting) => setting.value.includes(testSecretKey)),
        "the full key must not be stored in any setting"
      );
    } finally {
      setSecretsProvider(null);
    }
  });
});
