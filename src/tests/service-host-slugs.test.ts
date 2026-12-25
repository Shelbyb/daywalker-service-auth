import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  generateServiceHostSlug,
  isValidSlug,
  randomServiceWords,
  serviceHostedUrl,
} from "@/lib/hosted-domains";

describe("randomServiceWords", () => {
  it("returns two lowercase words joined by a hyphen", () => {
    for (let i = 0; i < 20; i++) {
      assert.match(randomServiceWords(), /^[a-z]+-[a-z]+$/);
    }
  });
});

describe("generateServiceHostSlug", () => {
  it("keeps the service slug and adds two words", () => {
    assert.match(generateServiceHostSlug("Sonalyze"), /^sonalyze-[a-z]+-[a-z]+$/);
  });

  it("falls back to 'service' when the slug has no usable characters", () => {
    assert.match(generateServiceHostSlug("!!!"), /^service-[a-z]+-[a-z]+$/);
  });

  it("stays a valid label for a long service slug", () => {
    const slug = generateServiceHostSlug("x".repeat(80));
    assert.ok(isValidSlug(slug));
    assert.ok(slug.length <= 63);
  });
});

describe("serviceHostedUrl", () => {
  it("builds an https address under the playground domain", () => {
    assert.equal(serviceHostedUrl("blue-birds"), "https://blue-birds.playground.daywalker.host");
  });
});
