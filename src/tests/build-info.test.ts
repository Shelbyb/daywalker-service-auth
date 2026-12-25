import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { getBuildInfo, getUptimeSeconds } from "@/lib/build-info";

const KEYS = ["APP_VERSION", "APP_COMMIT", "SOURCE_COMMIT", "APP_ENV", "NEXT_PUBLIC_APP_ENV"] as const;
const saved: Record<string, string | undefined> = {};

beforeEach(() => {
  for (const k of KEYS) {
    saved[k] = process.env[k];
    delete process.env[k];
  }
});

afterEach(() => {
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

describe("getBuildInfo", () => {
  it("reports 'unknown' when nothing is set", () => {
    assert.deepEqual(getBuildInfo(), { version: "unknown", commit: "unknown", environment: "local" });
  });

  it("trims the version and shortens the commit to 12 characters", () => {
    process.env.APP_VERSION = " 1.2.3 ";
    process.env.APP_COMMIT = "abcdef1234567890";
    assert.equal(getBuildInfo().version, "1.2.3");
    assert.equal(getBuildInfo().commit, "abcdef123456");
  });

  it("uses SOURCE_COMMIT when APP_COMMIT is not set", () => {
    process.env.SOURCE_COMMIT = "feedface00112233";
    assert.equal(getBuildInfo().commit, "feedface0011");
  });

  it("lowercases the environment name", () => {
    process.env.APP_ENV = "Staging";
    assert.equal(getBuildInfo().environment, "staging");
  });
});

describe("getUptimeSeconds", () => {
  it("returns a non-negative whole number", () => {
    const up = getUptimeSeconds();
    assert.ok(Number.isInteger(up));
    assert.ok(up >= 0);
  });
});
