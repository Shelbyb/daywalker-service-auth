import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { RateLimiter, type CounterStore } from "../lib/license/ratelimit";

/** A store shared by several limiter instances, the way Valkey is shared by several instances. */
function sharedStore(): CounterStore & { calls: number } {
  const counts = new Map<string, number>();
  return {
    calls: 0,
    async incrementWindow(key) {
      this.calls += 1;
      const n = (counts.get(key) ?? 0) + 1;
      counts.set(key, n);
      return n;
    },
  };
}

const failingStore: CounterStore = {
  async incrementWindow() {
    throw new Error("valkey unavailable");
  },
};

describe("license rate limiter", () => {
  it("shares one count across instances, so the limit holds for the whole fleet", async () => {
    const store = sharedStore();
    const instanceA = new RateLimiter("test-shared", 3, 60_000, store);
    const instanceB = new RateLimiter("test-shared", 3, 60_000, store);
    const now = 1_000_000;
    const results = [
      await instanceA.hit("ip:1", now),
      await instanceB.hit("ip:1", now),
      await instanceA.hit("ip:1", now),
      await instanceB.hit("ip:1", now), // fourth hit across both instances
    ];
    assert.deepEqual(results, [true, true, true, false]);
  });

  it("keeps separate keys separate", async () => {
    const limiter = new RateLimiter("test-keys", 1, 60_000, sharedStore());
    assert.equal(await limiter.hit("ip:1", 0), true);
    assert.equal(await limiter.hit("ip:2", 0), true);
    assert.equal(await limiter.hit("ip:1", 0), false);
  });

  it("falls back to per-process counts when the shared store is unavailable", async () => {
    const limiter = new RateLimiter("test-fallback", 2, 60_000, failingStore);
    assert.equal(await limiter.hit("ip:9", 0), true);
    assert.equal(await limiter.hit("ip:9", 0), true);
    assert.equal(await limiter.hit("ip:9", 0), false);
  });

  it("opens a new window after the period", async () => {
    const limiter = new RateLimiter("test-window", 1, 60_000, failingStore);
    assert.equal(await limiter.hit("ip:7", 0), true);
    assert.equal(await limiter.hit("ip:7", 0), false);
    assert.equal(await limiter.hit("ip:7", 60_000), true);
  });
});
