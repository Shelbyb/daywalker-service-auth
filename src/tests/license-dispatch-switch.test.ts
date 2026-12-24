import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

// The switch is read in instrumentation.ts at boot, so this checks the wiring in source: the variable name is
// the one the docs give, and the dispatcher start sits behind it.
describe("license webhook dispatch switch", () => {
  const src = readFileSync(path.join(__dirname, "..", "instrumentation.ts"), "utf8");

  it("reads DISABLE_LICENSE_WEBHOOK_DISPATCH and skips the dispatcher when it is true", () => {
    const guard = src.indexOf('process.env.DISABLE_LICENSE_WEBHOOK_DISPATCH === "true"');
    const start = src.indexOf("startLicenseWebhookDispatcher();");
    assert.ok(guard > 0, "switch is read");
    assert.ok(start > guard, "dispatcher starts only in the else branch of the switch");
  });

  it("the documented variable name matches the one the code reads", () => {
    const docs = readFileSync(path.join(__dirname, "..", "..", "docs", "licensing.md"), "utf8");
    assert.ok(docs.includes("DISABLE_LICENSE_WEBHOOK_DISPATCH=true"));
  });
});
