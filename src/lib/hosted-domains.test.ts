import { describe, it } from "node:test";
import assert from "node:assert";
import {
  generateSlug,
  hostedUrl,
  isValidSlug,
  normalizeHost,
  parseHostedHost,
  slugFromName,
  validateCustomDomain,
} from "@/lib/hosted-domains";

describe("hosted slugs", () => {
  it("accepts lowercase labels and rejects reserved or malformed ones", () => {
    assert.ok(isValidSlug("acme-shop"));
    assert.ok(!isValidSlug("auth"), "platform hostnames are reserved");
    assert.ok(!isValidSlug("-acme"));
    assert.ok(!isValidSlug("Acme"));
    assert.ok(!isValidSlug("a"), "one character is too short");
    assert.ok(!isValidSlug("a".repeat(64)), "labels are at most 63 characters");
  });

  it("builds a slug from the name and always returns a valid label", () => {
    assert.strictEqual(slugFromName("  Acme Shop! "), "acme-shop");
    assert.strictEqual(slugFromName("!!!"), null);
    assert.ok(isValidSlug(generateSlug("Acme Shop")));
    assert.ok(isValidSlug(generateSlug("!!!")));
    assert.strictEqual(hostedUrl("acme-shop"), "https://acme-shop.daywalker.host");
  });
});

describe("hosted host parsing", () => {
  it("normalizes case and port", () => {
    assert.strictEqual(normalizeHost("Acme-Shop.daywalker.host:443"), "acme-shop.daywalker.host");
    assert.strictEqual(normalizeHost(null), null);
  });

  it("recognises generated addresses and nothing deeper", () => {
    assert.deepStrictEqual(parseHostedHost("acme-shop.daywalker.host"), { kind: "slug", slug: "acme-shop" });
    assert.strictEqual(parseHostedHost("a.b.daywalker.host"), null);
    assert.strictEqual(parseHostedHost("daywalker.host"), null);
    assert.strictEqual(parseHostedHost("auth.daywalker.dev"), null);
    assert.strictEqual(parseHostedHost("api.daywalker.host"), null, "reserved labels are not addresses");
  });
});

describe("custom domain validation", () => {
  it("accepts a plain hostname and lowercases it", () => {
    assert.deepStrictEqual(validateCustomDomain("Shop.Example.com"), { ok: true, host: "shop.example.com" });
  });

  it("rejects bare names, paths, platform names and generated addresses", () => {
    assert.strictEqual(validateCustomDomain("localhost").ok, false);
    assert.strictEqual(validateCustomDomain("https://shop.example.com").ok, false);
    assert.strictEqual(validateCustomDomain("shop.example.com/cart").ok, false);
    assert.strictEqual(validateCustomDomain("acme.daywalker.host").ok, false);
    assert.strictEqual(validateCustomDomain("auth.daywalker.dev").ok, false);
    assert.strictEqual(validateCustomDomain("").ok, false);
    assert.strictEqual(validateCustomDomain(42).ok, false);
  });
});
