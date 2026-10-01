import { describe, it } from "node:test";
import assert from "node:assert";
import { dataStore } from "./data-store";

describe("Service Management & Entitlements", () => {
  it("should create and list services", async () => {
    const slug = `test-service-${Date.now()}`;
    const newService = await dataStore.createService({
      name: "Custom Test Service",
      slug,
      description: "Test service description",
      rateLimitPerMinute: 80,
      rateLimitPerHour: 1500,
      isActive: true,
    });

    assert.ok(newService.id);
    assert.strictEqual(newService.slug, slug);
    assert.strictEqual(newService.rateLimitPerMinute, 80);

    const lookup = await dataStore.getServiceBySlug(slug);
    assert.ok(lookup);
    assert.strictEqual(lookup?.name, "Custom Test Service");
  });

  it("should update service rate limits and status", async () => {
    const slug = `update-service-${Date.now()}`;
    const service = await dataStore.createService({
      name: "Initial Service",
      slug,
      rateLimitPerMinute: 50,
      rateLimitPerHour: 500,
    });

    const updated = await dataStore.updateService(service.id, {
      name: "Updated Service Name",
      rateLimitPerMinute: 200,
      isActive: false,
    });

    assert.ok(updated);
    assert.strictEqual(updated?.name, "Updated Service Name");
    assert.strictEqual(updated?.rateLimitPerMinute, 200);
    assert.strictEqual(updated?.isActive, false);
  });

  it("should grant and verify user service entitlements", async () => {
    const user = await dataStore.createUser({
      email: `user_ent_${Date.now()}@test.com`,
      name: "Entitlement Test User",
    });
    const service = await dataStore.createService({
      name: "Entitlement Target Service",
      slug: `ent-target-${Date.now()}`,
    });

    const userId = user.id;
    const serviceId = service.id;

    // Grant entitlement
    const grant = await dataStore.grantEntitlement(userId, serviceId);
    assert.strictEqual(grant.userId, userId);
    assert.strictEqual(grant.serviceId, serviceId);

    // Verify entitlement exists
    const hasAccess = await dataStore.hasEntitlement(userId, serviceId);
    assert.strictEqual(hasAccess, true);

    // Verify non-granted service has no access
    const noAccess = await dataStore.hasEntitlement(userId, "srv_non_existent");
    assert.strictEqual(noAccess, false);

    // Revoke entitlement
    await dataStore.revokeEntitlement(userId, serviceId);
    const afterRevoke = await dataStore.hasEntitlement(userId, serviceId);
    assert.strictEqual(afterRevoke, false);
  });
});
