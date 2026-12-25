import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { MAX_NAME_LENGTH, isNameWithinLimit, normalizeDisplayName } from "@/lib/profile-name";

describe("normalizeDisplayName", () => {
  it("trims and collapses internal whitespace", () => {
    assert.equal(normalizeDisplayName("  Ada \t  Lovelace  "), "Ada Lovelace");
  });

  it("turns blank input into an empty string", () => {
    assert.equal(normalizeDisplayName("   "), "");
  });
});

describe("isNameWithinLimit", () => {
  it("allows a name up to the limit and refuses one past it", () => {
    assert.equal(isNameWithinLimit("x".repeat(MAX_NAME_LENGTH)), true);
    assert.equal(isNameWithinLimit("x".repeat(MAX_NAME_LENGTH + 1)), false);
  });
});
