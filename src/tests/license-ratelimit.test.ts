import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { harness, type Harness } from "./license-api-helpers";

// The license routes count through the platform rate limiter. These tests check the limit reaches the caller.
describe("license rate limits", () => {
  let h: Harness;
  before(async () => {
    h = await harness();
    await h.reset();
  });
  after(async () => {
    await h.close();
  });

  it("refresh from one address is refused after its per-minute budget", async () => {
    const body = { refresh_token: "not-a-real-token", device_id: "dev_limit_test" };
    let last = 0;
    for (let i = 0; i < 121; i++) {
      const r = await h.app.inject({ method: "POST", url: "/api/v1/refresh-tokens", payload: body, headers: { "x-forwarded-for": "198.51.100.50" } });
      last = r.statusCode;
    }
    assert.equal(last, 429);
  });

  it("the budget resets with the test harness", async () => {
    await h.reset();
    const r = await h.app.inject({ method: "POST", url: "/api/v1/refresh-tokens", payload: { refresh_token: "x", device_id: "dev_limit_test" }, headers: { "x-forwarded-for": "198.51.100.50" } });
    assert.notEqual(r.statusCode, 429);
  });
});
