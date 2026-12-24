import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { normalizeIncludedKeys } from "@/lib/plan-features";

describe("normalizeIncludedKeys", () => {
  it("trims and de-duplicates keys", () => {
    const r = normalizeIncludedKeys([" shop:ai ", "shop:ai", "shop:export"]);
    assert.equal(r.ok, true);
    if (r.ok) assert.deepEqual(r.keys, ["shop:ai", "shop:export"]);
  });

  it("accepts an empty set, which clears a plan", () => {
    const r = normalizeIncludedKeys([]);
    assert.equal(r.ok, true);
    if (r.ok) assert.deepEqual(r.keys, []);
  });

  it("rejects a non-array, blank keys and overlong keys", () => {
    assert.equal(normalizeIncludedKeys("shop:ai").ok, false);
    assert.equal(normalizeIncludedKeys(["   "]).ok, false);
    assert.equal(normalizeIncludedKeys(["x".repeat(121)]).ok, false);
    assert.equal(normalizeIncludedKeys([42]).ok, false);
  });
});
