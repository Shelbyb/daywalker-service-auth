import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_STYLE_PRESET, STYLE_PRESETS, isStylePreset, resolveStylePreset } from "@/lib/storefront-presets";
import { formatPrice } from "@/components/storefront/format";

describe("storefront style presets", () => {
  it("accepts each known preset and rejects everything else", () => {
    for (const p of STYLE_PRESETS) assert.equal(isStylePreset(p), true);
    assert.equal(isStylePreset("neon"), false);
    assert.equal(isStylePreset(null), false);
    assert.equal(isStylePreset(7), false);
  });

  it("resolves a stored value, or falls back to the default when it is missing or invalid", () => {
    assert.equal(resolveStylePreset("classic"), "classic");
    assert.equal(resolveStylePreset(undefined), DEFAULT_STYLE_PRESET);
    assert.equal(resolveStylePreset("neon"), DEFAULT_STYLE_PRESET);
  });
});

describe("formatPrice", () => {
  it("formats cents as a currency amount", () => {
    assert.equal(formatPrice(1900, "usd"), "$19.00");
    assert.equal(formatPrice(0, "usd"), "$0.00");
  });

  it("uppercases the currency code before formatting", () => {
    assert.equal(formatPrice(1000, "usd"), formatPrice(1000, "USD"));
  });
});
