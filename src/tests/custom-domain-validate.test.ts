import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { validateCustomDomain } from "@/lib/hosted-domains";

describe("validateCustomDomain", () => {
  it("accepts a plain hostname and normalizes it", () => {
    assert.deepEqual(validateCustomDomain("Shop.Example.com"), { ok: true, host: "shop.example.com" });
  });

  it("asks for a domain when none is given", () => {
    assert.deepEqual(validateCustomDomain(""), { ok: false, message: "A domain is required" });
    assert.deepEqual(validateCustomDomain(42), { ok: false, message: "A domain is required" });
  });

  it("rejects values that are not bare hostnames", () => {
    assert.deepEqual(validateCustomDomain("https://shop.example.com"), {
      ok: false,
      message: "That isn't a valid domain name",
    });
    assert.deepEqual(validateCustomDomain("single"), { ok: false, message: "That isn't a valid domain name" });
  });

  it("points platform-hosted names to the generated address", () => {
    assert.deepEqual(validateCustomDomain("acme.daywalker.host"), {
      ok: false,
      message: "Use a generated address under daywalker.host instead",
    });
  });

  it("refuses the platform's own domain", () => {
    assert.deepEqual(validateCustomDomain("auth.daywalker.dev"), {
      ok: false,
      message: "That domain belongs to the platform",
    });
  });
});
