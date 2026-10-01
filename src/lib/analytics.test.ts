import { describe, it } from "node:test";
import assert from "node:assert";
import { dataStore } from "./data-store";
import { GET as getAnalyticsRoute } from "@/app/api/v1/admin/analytics/overview/route";
import { createTestSession } from "@/tests/helpers";

describe("Analytics Pipeline & Aggregations", () => {
  it("should calculate summary metrics, time buckets, and service adoption", async () => {
    // Generate admin auth token for the request
    const { token: adminToken } = await createTestSession("ADMIN");

    const req = new Request("http://localhost:3000/api/v1/admin/analytics/overview?period=7d", {
      method: "GET",
      headers: {
        Authorization: `Bearer ${adminToken}`,
      },
    });

    const res = await getAnalyticsRoute(req);
    assert.strictEqual(res.status, 200);

    const body = await res.json();
    assert.strictEqual(body.success, true);
    assert.strictEqual(body.period, "7d");
    assert.ok(body.metrics);
    assert.strictEqual(typeof body.metrics.totalRequests, "number");
    assert.strictEqual(typeof body.metrics.successRate, "number");
    assert.ok(Array.isArray(body.timeSeries));
    assert.ok(Array.isArray(body.serviceBreakdown));
    assert.ok(Array.isArray(body.tokenLeaderboard));
    if (body.tokenLeaderboard.length > 0) {
      const topToken = body.tokenLeaderboard[0];
      assert.strictEqual(typeof topToken.id, "string");
      assert.strictEqual(typeof topToken.totalCalls, "number");
      assert.doesNotThrow(() => {
        topToken.totalCalls.toLocaleString();
      });
    }
  });
});
