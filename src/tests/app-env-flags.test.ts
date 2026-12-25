import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { getAppEnv, isLocalEnv, isProductionEnv } from "@/lib/env";

const KEYS = ["APP_ENV", "NEXT_PUBLIC_APP_ENV"] as const;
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

describe("getAppEnv", () => {
  it("defaults to local", () => {
    assert.equal(getAppEnv(), "local");
    assert.equal(isLocalEnv(), true);
  });

  it("reads the public variable when the server one is not set", () => {
    process.env.NEXT_PUBLIC_APP_ENV = "staging";
    assert.equal(getAppEnv(), "staging");
  });

  it("prefers APP_ENV, and trims and lowercases it", () => {
    process.env.NEXT_PUBLIC_APP_ENV = "staging";
    process.env.APP_ENV = "  PRODUCTION ";
    assert.equal(getAppEnv(), "production");
  });
});

describe("environment flags", () => {
  it("isProductionEnv is true only for production", () => {
    process.env.APP_ENV = "production";
    assert.equal(isProductionEnv(), true);
    assert.equal(isLocalEnv(), false);
    process.env.APP_ENV = "staging";
    assert.equal(isProductionEnv(), false);
  });
});
