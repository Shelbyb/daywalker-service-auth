import { describe, it } from "node:test";
import assert from "node:assert";
import sharp from "sharp";
import { createLogoBlurDataUrl } from "@/lib/s3-logos";

describe("logo blur placeholder", () => {
  it("makes a small WebP data URL from a PNG logo", async () => {
    const png = await sharp({ create: { width: 400, height: 200, channels: 3, background: { r: 200, g: 30, b: 30 } } })
      .png()
      .toBuffer();
    const url = await createLogoBlurDataUrl(png);
    assert.ok(url !== null && url.startsWith("data:image/webp;base64,"));
    assert.ok(url.length < 1000, "placeholder stays tiny");
  });

  it("returns null for bytes that aren't an image", async () => {
    assert.strictEqual(await createLogoBlurDataUrl(Buffer.from("not an image")), null);
  });
});
