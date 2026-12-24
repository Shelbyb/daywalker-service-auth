import { describe, it } from "node:test";
import assert from "node:assert";
import { validateFeatures, MAX_FEATURES } from "@/lib/features";

const feature = (over: Record<string, unknown> = {}) => ({ displayName: "AI helper", description: "Ask questions", key: "shop:premium:ai", ...over });

describe("validateFeatures", () => {
  it("accepts a list and sets display order from position", () => {
    const r = validateFeatures([feature(), feature({ key: "shop:basic", displayName: "Basic" })]);
    assert.ok(r.ok);
    assert.deepStrictEqual(r.features.map((f) => f.sortOrder), [0, 1]);
    assert.strictEqual(r.features[0].displayName, "AI helper");
  });

  it("rejects a non-list", () => {
    assert.strictEqual(validateFeatures("nope").ok, false);
  });

  it("rejects a missing or blank name", () => {
    assert.strictEqual(validateFeatures([feature({ displayName: "   " })]).ok, false);
  });

  it("rejects keys with spaces or uppercase letters", () => {
    assert.strictEqual(validateFeatures([feature({ key: "Has Space" })]).ok, false);
    assert.strictEqual(validateFeatures([feature({ key: "UPPER" })]).ok, false);
  });

  it("rejects duplicate keys", () => {
    assert.strictEqual(validateFeatures([feature(), feature({ displayName: "Other" })]).ok, false);
  });

  it("rejects too many features", () => {
    const many = Array.from({ length: MAX_FEATURES + 1 }, (_, i) => feature({ key: `k${i}` }));
    assert.strictEqual(validateFeatures(many).ok, false);
  });
});
