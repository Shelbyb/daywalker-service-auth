import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { normalizeHost, parseHostedHost } from "@/lib/hosted-domains";

describe("normalizeHost", () => {
  it("lowercases the host and removes the port", () => {
    assert.equal(normalizeHost("Shop.Example.com:443"), "shop.example.com");
  });

  it("removes a trailing dot", () => {
    assert.equal(normalizeHost("shop.example.com."), "shop.example.com");
  });

  it("returns null for a missing host", () => {
    assert.equal(normalizeHost(null), null);
    assert.equal(normalizeHost(undefined), null);
    assert.equal(normalizeHost(""), null);
  });
});

describe("parseHostedHost", () => {
  it("reads a generated storefront address", () => {
    assert.deepEqual(parseHostedHost("Acme-Shop.daywalker.host:443"), { kind: "slug", slug: "acme-shop" });
  });

  it("reads a generated service address", () => {
    assert.deepEqual(parseHostedHost("shop.playground.daywalker.host"), { kind: "service", slug: "shop" });
  });

  it("rejects names nested deeper than one label under the base domain", () => {
    assert.equal(parseHostedHost("a.b.daywalker.host"), null);
    assert.equal(parseHostedHost("x.y.playground.daywalker.host"), null);
  });

  it("rejects reserved labels", () => {
    assert.equal(parseHostedHost("www.daywalker.host"), null);
    assert.equal(parseHostedHost("api.playground.daywalker.host"), null);
  });

  it("returns null for hosts that are not ours", () => {
    assert.equal(parseHostedHost("example.com"), null);
    assert.equal(parseHostedHost(null), null);
  });
});
