import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { generateSlug, hostedUrl, isValidSlug, slugFromName } from "@/lib/hosted-domains";

describe("slugFromName", () => {
  it("turns a display name into a lowercase hyphenated label", () => {
    assert.equal(slugFromName("Acme Shop!"), "acme-shop");
  });

  it("drops punctuation and collapses runs of separators", () => {
    assert.equal(slugFromName("  Hello___World -- 2026  "), "hello-world-2026");
  });

  it("returns null when fewer than two usable characters remain", () => {
    assert.equal(slugFromName("!!!"), null);
    assert.equal(slugFromName("a"), null);
  });

  it("caps the slug at 40 characters without leaving a trailing hyphen", () => {
    const slug = slugFromName("a".repeat(39) + " bbbb");
    assert.ok(slug);
    assert.ok(slug.length <= 40);
    assert.ok(!slug.endsWith("-"));
  });
});

describe("generateSlug", () => {
  it("adds a random hex suffix to the name's slug", () => {
    const slug = generateSlug("Acme Shop");
    assert.match(slug, /^acme-shop-[0-9a-f]{6}$/);
    assert.ok(isValidSlug(slug));
  });

  it("falls back to 'store' when the name has no usable characters", () => {
    assert.match(generateSlug("!!!"), /^store-[0-9a-f]{6}$/);
  });
});

describe("isValidSlug", () => {
  it("rejects non-strings and reserved words", () => {
    assert.equal(isValidSlug(42), false);
    assert.equal(isValidSlug(undefined), false);
    assert.equal(isValidSlug("ab-cd-ef"), true);
  });
});

describe("hostedUrl", () => {
  it("builds an https address under the hosted base domain", () => {
    assert.equal(hostedUrl("acme-shop"), "https://acme-shop.daywalker.host");
  });
});
