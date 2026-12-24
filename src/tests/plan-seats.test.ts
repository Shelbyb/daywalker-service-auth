import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { normalizePlan } from "@/lib/app-plans";

const base = { name: "Pack", monthlyPriceCents: 4900 };

describe("plan seats", () => {
  it("accepts a whole-number seat limit and stores it", () => {
    const r = normalizePlan({ ...base, seats: 5 });
    assert.equal(r.ok, true);
    if (r.ok) assert.equal(r.value.seats, 5);
  });

  it("treats a missing seat limit as unlimited", () => {
    const r = normalizePlan(base);
    assert.equal(r.ok, true);
    if (r.ok) assert.equal(r.value.seats, null);
  });

  it("rejects zero, fractions and text", () => {
    for (const seats of [0, 1.5, "5"]) {
      const r = normalizePlan({ ...base, seats });
      assert.equal(r.ok, false, `seats=${String(seats)} should be rejected`);
    }
  });
});
