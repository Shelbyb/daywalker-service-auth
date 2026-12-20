import { test } from "node:test";
import assert from "node:assert/strict";
import { validateFeatureKey, licenseFeatureId, parseLicenseFeatureId } from "../lib/license-features";

const APP = "0190f3a2-7c1e-7d4b-9a2f-6e1c8b3d5a10";

test("accepts the documented identifiers", () => {
  for (const key of ["appname:premium:ai", "appname:export:pdf", "seats", "a-b_c", "x1:2y:3"]) {
    assert.deepEqual(validateFeatureKey(key), { ok: true }, key);
  }
});

test("rejects bad identifiers with a reason", () => {
  assert.deepEqual(validateFeatureKey(""), { ok: false, reason: "required" });
  assert.deepEqual(validateFeatureKey(undefined), { ok: false, reason: "required" });
  assert.deepEqual(validateFeatureKey("Premium"), { ok: false, reason: "invalid-characters" });
  assert.deepEqual(validateFeatureKey("a:b:c:d:e"), { ok: false, reason: "too-many-segments" });
  assert.deepEqual(validateFeatureKey("a::b"), { ok: false, reason: "empty-segment" });
  assert.deepEqual(validateFeatureKey(":a"), { ok: false, reason: "empty-segment" });
  assert.deepEqual(validateFeatureKey("-a"), { ok: false, reason: "invalid-characters" });
  assert.deepEqual(validateFeatureKey("a b"), { ok: false, reason: "invalid-characters" });
  assert.deepEqual(validateFeatureKey("a".repeat(81)), { ok: false, reason: "too-long" });
  assert.deepEqual(validateFeatureKey("a".repeat(80)), { ok: true });
});

test("builds the license form with the application UUID prefix", () => {
  assert.equal(licenseFeatureId(APP, "appname:premium:ai"), `${APP}:appname:premium:ai`);
  assert.equal(licenseFeatureId(APP.toUpperCase(), "seats"), `${APP}:seats`);
  assert.throws(() => licenseFeatureId("not-a-uuid", "seats"));
  assert.throws(() => licenseFeatureId(APP, "Bad Key"));
});

test("parses a license feature id back into application and key", () => {
  assert.deepEqual(parseLicenseFeatureId(`${APP}:appname:premium:ai`), {
    applicationId: APP,
    key: "appname:premium:ai",
  });
  assert.equal(parseLicenseFeatureId("appname:premium:ai"), null);
  assert.equal(parseLicenseFeatureId(`${APP}|seats`), null);
  assert.equal(parseLicenseFeatureId(`${APP}:Bad`), null);
});
