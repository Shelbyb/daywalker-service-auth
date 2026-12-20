import { describe, it } from "node:test";
import assert from "node:assert";
import { readFileSync } from "node:fs";
import path from "node:path";

describe("embed stylesheet", () => {
  it("is the same file the hosted storefront uses", () => {
    const source = readFileSync(path.join(process.cwd(), "src/components/storefront/storefront.css"), "utf8");
    const served = readFileSync(path.join(process.cwd(), "public/embed/storefront.css"), "utf8");
    assert.strictEqual(served, source, "copy public/embed/storefront.css after editing the component stylesheet");
  });
});
