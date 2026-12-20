import { describe, it } from "node:test";
import assert from "node:assert";
import valkey, { getIsValkeyConnected } from "@/lib/valkey";
import { recordServiceQuotaUse } from "@/lib/service-quota";

describe("quota counters in Valkey", () => {
  it("counts successful validations per subscriber, application, month and hour", async () => {
    if (!getIsValkeyConnected()) return; // needs a running Valkey; CI provides one
    const applicationId = `app-${Date.now()}`;
    const subscriberId = `sub-${Date.now()}`;
    const now = new Date(Date.UTC(2026, 11, 20, 15, 30));
    await recordServiceQuotaUse({ applicationId }, subscriberId, now);
    await recordServiceQuotaUse({ applicationId }, subscriberId, now);
    assert.strictEqual(await valkey.get(`quota:req:${applicationId}:${subscriberId}:m:202612`), "2");
    assert.strictEqual(await valkey.get(`quota:req:${applicationId}:${subscriberId}:h:2026122015`), "2");
    assert.ok((await valkey.ttl(`quota:req:${applicationId}:${subscriberId}:m:202612`)) > 0);
  });

  it("does nothing for a service without an application", async () => {
    await recordServiceQuotaUse({ applicationId: null }, "sub-none");
  });
});
