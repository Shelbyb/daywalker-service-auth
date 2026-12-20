import { describe, it } from "node:test";
import assert from "node:assert";
import { normalizeOrigin, corsHeadersFor } from "@/lib/cors";

describe("consent CORS", () => {
  it("accepts https origins and localhost, and rejects paths, wildcards and plain http", () => {
    assert.strictEqual(normalizeOrigin("https://shop.example.com/"), "https://shop.example.com");
    assert.strictEqual(normalizeOrigin("http://localhost:3000"), "http://localhost:3000");
    assert.strictEqual(normalizeOrigin("https://shop.example.com/cart"), null);
    assert.strictEqual(normalizeOrigin("https://*.example.com"), null);
    assert.strictEqual(normalizeOrigin("http://shop.example.com"), null);
    assert.strictEqual(normalizeOrigin("not a url"), null);
  });

  it("only reflects origins on the application's list", () => {
    const allowed = ["https://shop.example.com"];
    const ok = corsHeadersFor("https://shop.example.com", allowed, true);
    assert.strictEqual(ok["Access-Control-Allow-Origin"], "https://shop.example.com");
    assert.strictEqual(ok["Access-Control-Allow-Credentials"], "true");
    const other = corsHeadersFor("https://evil.example.net", allowed, true);
    assert.strictEqual(other["Access-Control-Allow-Origin"], undefined);
    assert.strictEqual(other.Vary, "Origin");
  });

  it("sends no credentials header when credentials aren't needed", () => {
    const h = corsHeadersFor("https://shop.example.com", ["https://shop.example.com"], false);
    assert.strictEqual(h["Access-Control-Allow-Credentials"], undefined);
  });
});
