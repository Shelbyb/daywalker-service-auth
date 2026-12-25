import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseInterval, parsePlanId } from "@/lib/checkout-query";

describe("parseInterval", () => {
  it("accepts year, and defaults everything else to month", () => {
    assert.equal(parseInterval("year"), "year");
    assert.equal(parseInterval("month"), "month");
    assert.equal(parseInterval("week"), "month");
    assert.equal(parseInterval(undefined), "month");
    assert.equal(parseInterval(["year"]), "month");
  });
});

describe("parsePlanId", () => {
  it("returns a non-empty string as is", () => {
    assert.equal(parsePlanId("plan_123"), "plan_123");
  });

  it("returns null for missing, blank, or repeated values", () => {
    assert.equal(parsePlanId(undefined), null);
    assert.equal(parsePlanId("   "), null);
    assert.equal(parsePlanId(["a", "b"]), null);
  });
});
