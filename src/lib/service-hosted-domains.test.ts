import { describe, it } from "node:test";
import assert from "node:assert";
import { generateServiceHostSlug, parseHostedHost, serviceHostedUrl, SERVICE_HOSTED_BASE_DOMAIN } from "@/lib/hosted-domains";

describe("service hosted addresses", () => {
  it("builds <service-slug>-<adjective>-<noun> from the service slug", () => {
    const label = generateServiceHostSlug("sonalyze");
    assert.match(label, /^sonalyze-[a-z]+-[a-z]+$/);
  });

  it("keeps the label within the 63-character limit for long slugs", () => {
    const label = generateServiceHostSlug("a".repeat(80));
    assert.ok(label.length <= 63, `label too long: ${label.length}`);
    assert.match(label, /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])$/);
  });

  it("falls back to a valid label when the slug has no usable characters", () => {
    const label = generateServiceHostSlug("!!!");
    assert.match(label, /^[a-z0-9]/);
  });

  it("parses a service address under the playground base", () => {
    assert.deepStrictEqual(parseHostedHost(`sonalyze-blue-birds.${SERVICE_HOSTED_BASE_DOMAIN}`), {
      kind: "service",
      slug: "sonalyze-blue-birds",
    });
  });

  it("does not treat the bare playground base or deeper names as service addresses", () => {
    assert.strictEqual(parseHostedHost(SERVICE_HOSTED_BASE_DOMAIN), null);
    assert.strictEqual(parseHostedHost(`a.b.${SERVICE_HOSTED_BASE_DOMAIN}`), null);
  });

  it("builds the public URL", () => {
    assert.strictEqual(serviceHostedUrl("sonalyze-blue-birds"), "https://sonalyze-blue-birds.playground.daywalker.host");
  });
});
