import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { siteUrl } from "@/lib/site-url";

const KEY = "NEXT_PUBLIC_APP_URL";
let saved: string | undefined;

beforeEach(() => {
  saved = process.env[KEY];
});

afterEach(() => {
  if (saved === undefined) delete process.env[KEY];
  else process.env[KEY] = saved;
});

describe("siteUrl", () => {
  it("falls back to localhost when the app URL is not set", () => {
    delete process.env[KEY];
    assert.equal(siteUrl(), "http://localhost:3000");
  });

  it("removes trailing slashes from the configured URL", () => {
    process.env[KEY] = "https://shop.example.com///";
    assert.equal(siteUrl(), "https://shop.example.com");
  });

  it("returns a configured URL without a trailing slash unchanged", () => {
    process.env[KEY] = "https://shop.example.com/base";
    assert.equal(siteUrl(), "https://shop.example.com/base");
  });
});
