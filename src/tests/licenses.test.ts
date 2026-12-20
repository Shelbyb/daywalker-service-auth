import { test } from "node:test";
import assert from "node:assert/strict";
import { decideLicense } from "../lib/licenses";
import type { LicenseClaims } from "../lib/license-token";

const APP = "0190f3a2-7c1e-7d4b-9a2f-6e1c8b3d5a10";
const OTHER = "0190f4b1-2d3e-7a6c-8b1d-9e0f2a4c6b87";
const NOW = new Date("2026-12-20T12:00:00Z");
const exp = (d: string) => Math.floor(new Date(d).getTime() / 1000);

const claims = {
  sub: "5c2b7e10-3f8a-4d2e-9b6c-1a0e4f7d9c31",
  lic: { type: "paid", buyer: "buyer" },
  apps: [
    { id: APP, name: "AI Studio", exp: exp("2027-06-01T00:00:00Z"), features: [`${APP}:appname:premium:ai`] },
    { id: OTHER, name: "Team Reports", exp: exp("2026-12-01T00:00:00Z"), features: [] },
  ],
} as unknown as LicenseClaims;

const ok = { ok: true as const, claims };

test("a bad token reports its reason", () => {
  assert.deepEqual(decideLicense({ verified: { ok: false, reason: "bad-signature" }, revoked: false }), {
    valid: false,
    reason: "bad-signature",
  });
});

test("a revoked license is refused even with a good token", () => {
  assert.deepEqual(decideLicense({ verified: ok, revoked: true, now: NOW }), { valid: false, reason: "revoked" });
});

test("reports the application's expiry and whether a feature is granted", () => {
  const r = decideLicense({ verified: ok, revoked: false, applicationUuid: APP, feature: "appname:premium:ai", now: NOW });
  assert.equal(r.valid, true);
  if (r.valid) {
    assert.equal(r.feature, true);
    assert.equal(r.application?.exp, exp("2027-06-01T00:00:00Z"));
  }
});

test("a feature not in the license is reported as not granted", () => {
  const r = decideLicense({ verified: ok, revoked: false, applicationUuid: APP, feature: "appname:export:pdf", now: NOW });
  assert.equal(r.valid && r.feature, false);
});

test("an application that is not in the license has no entitlement", () => {
  assert.deepEqual(decideLicense({ verified: ok, revoked: false, applicationUuid: "0190f000-0000-7000-8000-000000000000", now: NOW }), {
    valid: false,
    reason: "no-entitlement",
  });
});

test("an application whose entitlement has ended has no entitlement, while the others stay valid", () => {
  const r = decideLicense({ verified: ok, revoked: false, applicationUuid: OTHER, now: NOW });
  assert.deepEqual(r, { valid: false, reason: "no-entitlement" });
  assert.equal(decideLicense({ verified: ok, revoked: false, applicationUuid: APP, now: NOW }).valid, true);
});

test("without an application, a license with no live entitlement is expired", () => {
  const late = new Date("2028-01-01T00:00:00Z");
  assert.deepEqual(decideLicense({ verified: ok, revoked: false, now: late }), { valid: false, reason: "expired" });
  assert.equal(decideLicense({ verified: ok, revoked: false, now: NOW }).valid, true);
});

import { hashDeviceId } from "../lib/licenses";

test("device ids are stored as a hash, stable per id", () => {
  const h = hashDeviceId("device-123");
  assert.match(h, /^[0-9a-f]{64}$/);
  assert.equal(h, hashDeviceId("device-123"));
  assert.notEqual(h, hashDeviceId("device-124"));
  assert.ok(!h.includes("device-123"));
});
