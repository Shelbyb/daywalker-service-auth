import { describe, it } from "node:test";
import assert from "node:assert";
import {
  resolveConsent,
  readVisitorCookie,
  visitorSetCookieHeader,
  newVisitorId,
  secondsUntilMonthEnd,
  type ConsentLevel,
  accountVisitorMember,
  fingerprintVisitorId,
  isFingerprint,
} from "@/lib/consent";

const on: ConsentLevel = { enabled: true, text: "App text", fingerprintEnabled: false, disabledRegions: [] };
const platformOn: ConsentLevel = { enabled: true, text: "Platform text", fingerprintEnabled: true, disabledRegions: [] };

describe("resolveConsent", () => {
  it("platform off is an absolute kill switch", () => {
    const r = resolveConsent({ platform: { ...platformOn, enabled: false }, user: on, application: on }, "US");
    assert.strictEqual(r.enabled, false);
    assert.strictEqual(r.reason, "platform_disabled");
  });

  it("the application level beats the account level", () => {
    const r = resolveConsent({ platform: platformOn, user: { ...on, text: "account" }, application: { ...on, text: "app" } }, null);
    assert.strictEqual(r.enabled, true);
    assert.strictEqual(r.text, "app");
  });

  it("an application can turn the form off while the account has it on", () => {
    const r = resolveConsent({ platform: platformOn, user: on, application: { ...on, enabled: false } }, null);
    assert.strictEqual(r.enabled, false);
  });

  it("a region listed at any level hides the form, including subregions", () => {
    const levels = { platform: platformOn, user: { ...on, disabledRegions: ["DE"] }, application: null };
    assert.strictEqual(resolveConsent(levels, "DE").enabled, false);
    assert.strictEqual(resolveConsent(levels, "DE").reason, "region_disabled");
    const state = { platform: { ...platformOn, disabledRegions: ["US-CA"] }, user: null, application: null };
    assert.strictEqual(resolveConsent(state, "US-CA").enabled, false);
    assert.strictEqual(resolveConsent(state, "US-NY").enabled, true);
  });

  it("fingerprinting needs both the platform and the specific level", () => {
    const withApp = resolveConsent({ platform: platformOn, user: null, application: { ...on, fingerprintEnabled: true } }, null);
    assert.strictEqual(withApp.fingerprintEnabled, true);
    const platformOff = resolveConsent({ platform: { ...platformOn, fingerprintEnabled: false }, user: null, application: { ...on, fingerprintEnabled: true } }, null);
    assert.strictEqual(platformOff.fingerprintEnabled, false);
  });

  it("with no settings saved, the form is off", () => {
    assert.strictEqual(resolveConsent({ platform: null, user: null, application: null }, "US").enabled, false);
  });
});

describe("visitor cookie", () => {
  it("reads back a valid identifier and ignores anything else", () => {
    const id = newVisitorId();
    assert.strictEqual(readVisitorCookie(`other=1; sa_vid=${id}`), id);
    assert.strictEqual(readVisitorCookie("sa_vid=not-a-uuid"), null);
    assert.strictEqual(readVisitorCookie(null), null);
  });

  it("is HttpOnly, Secure, and expires at the end of the month", () => {
    const now = new Date(Date.UTC(2026, 11, 20, 12, 0, 0));
    const header = visitorSetCookieHeader(newVisitorId(), now);
    assert.match(header, /HttpOnly/);
    assert.match(header, /Secure/);
    assert.match(header, /SameSite=None/);
    const expectedSeconds = Math.floor((Date.UTC(2027, 0, 1) - now.getTime()) / 1000);
    assert.strictEqual(secondsUntilMonthEnd(now), expectedSeconds);
  });

  it("produces a valid v4 identifier", () => {
    assert.match(newVisitorId(), /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
});

describe("signed-in and fingerprint identifiers", () => {
  it("gives a signed-in user the same member per application, and different across applications", () => {
    assert.strictEqual(accountVisitorMember("app-1", "user-9"), accountVisitorMember("app-1", "user-9"));
    assert.notStrictEqual(accountVisitorMember("app-1", "user-9"), accountVisitorMember("app-2", "user-9"));
    assert.ok(!accountVisitorMember("app-1", "user-9").includes("user-9"), "raw account id must not appear");
  });

  it("accepts only hex fingerprints of a sane length", () => {
    assert.ok(isFingerprint("a".repeat(32)));
    assert.ok(!isFingerprint("a".repeat(31)));
    assert.ok(!isFingerprint("zz".repeat(20)));
    assert.ok(!isFingerprint(undefined));
  });

  it("derives a fingerprint identifier per application and month, without the raw value", () => {
    process.env.CONSENT_FINGERPRINT_SECRET = "test-secret-for-fingerprints";
    const fp = "ab".repeat(16);
    const jan = new Date("2026-01-15T00:00:00Z");
    const feb = new Date("2026-02-15T00:00:00Z");
    assert.strictEqual(fingerprintVisitorId("app-1", fp, jan), fingerprintVisitorId("app-1", fp, jan));
    assert.notStrictEqual(fingerprintVisitorId("app-1", fp, jan), fingerprintVisitorId("app-1", fp, feb));
    assert.notStrictEqual(fingerprintVisitorId("app-1", fp, jan), fingerprintVisitorId("app-2", fp, jan));
    assert.ok(!fingerprintVisitorId("app-1", fp, jan).includes(fp));
  });
});
