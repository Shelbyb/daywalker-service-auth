import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, validatePasswordStrength } from "@/lib/password";

describe("validatePasswordStrength", () => {
  it("accepts a long password with three character classes", () => {
    assert.equal(validatePasswordStrength("Correct-horse-1"), null);
  });

  it("requires a string", () => {
    assert.equal(validatePasswordStrength(undefined), "Password is required");
    assert.equal(validatePasswordStrength(12345678901234), "Password is required");
  });

  it("requires the minimum length, which the buyer forms also show", () => {
    assert.equal(PASSWORD_MIN_LENGTH, 12);
    assert.match(validatePasswordStrength("Abc-123456") ?? "", /at least 12/);
    assert.match(validatePasswordStrength("Abc-1234567") ?? "", /at least 12/);
    assert.equal(validatePasswordStrength("Abc-12345678"), null);
  });

  it("refuses more than the bcrypt byte limit", () => {
    const tooLong = "Aa1-".repeat(PASSWORD_MAX_LENGTH);
    assert.match(validatePasswordStrength(tooLong) ?? "", /at most 72 bytes/);
  });

  it("counts bytes, not characters, against the limit", () => {
    // Each é is two bytes, so 40 of them are 80 bytes: over the limit despite only 40 characters.
    const accents = "é".repeat(40);
    assert.match(validatePasswordStrength(accents) ?? "", /bytes/);
  });

  it("needs at least three of lowercase, uppercase, digit and symbol", () => {
    assert.match(validatePasswordStrength("alllowercaseonly") ?? "", /three of/);
    assert.match(validatePasswordStrength("abcdefghijk1") ?? "", /three of/);
    assert.equal(validatePasswordStrength("abcdefghijk1!"), null);
  });
});
