import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isValidSlug } from "@/lib/hosted-domains";

describe("isValidSlug: reserved names", () => {
  it("rejects labels the platform keeps for its own hostnames", () => {
    for (const reserved of ["www", "api", "app", "admin", "auth", "playground"]) {
      assert.equal(isValidSlug(reserved), false, reserved);
    }
  });
});

describe("isValidSlug: shape", () => {
  it("rejects labels shorter than three characters", () => {
    assert.equal(isValidSlug("ab"), false);
  });

  it("rejects leading or trailing hyphens", () => {
    assert.equal(isValidSlug("-abc"), false);
    assert.equal(isValidSlug("abc-"), false);
  });

  it("rejects labels longer than 63 characters", () => {
    assert.equal(isValidSlug("a".repeat(64)), false);
    assert.equal(isValidSlug("a".repeat(63)), true);
  });

  it("accepts a normal label containing hyphens", () => {
    assert.equal(isValidSlug("acme-shop-2026"), true);
  });
});
