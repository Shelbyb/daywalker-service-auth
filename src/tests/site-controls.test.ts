import { describe, it, before, after } from "node:test";
import assert from "node:assert";
import crypto from "node:crypto";
import prisma from "@/lib/prisma";
import type { AuthContext } from "@/lib/auth";
import {
  setFlag,
  setBanner,
  listBanners,
  getPublicSiteState,
  ControlValidationError,
  parseAudience,
} from "@/lib/site-controls";

const RUN = crypto.randomBytes(3).toString("hex");
const FLAG = `test.flag_${RUN}`;

const auth = { type: "USER", user: { id: "admin-test", email: "admin@test.com", name: null, role: "ADMIN" } } as AuthContext;

describe("feature flags and site banners", () => {
  before(async () => {
    await prisma.siteBanner.deleteMany({});
  });
  after(async () => {
    await prisma.featureFlag.deleteMany({ where: { key: FLAG } });
    await prisma.siteBanner.deleteMany({});
  });

  it("creates and toggles a flag, and only enabled flags are public", async () => {
    await setFlag(FLAG, { enabled: true, description: "test" }, auth);
    let state = await getPublicSiteState(false);
    assert.strictEqual(state.flags[FLAG], true);

    await setFlag(FLAG, { enabled: false }, auth);
    state = await getPublicSiteState(false);
    assert.strictEqual(state.flags[FLAG], undefined);

    const audit = await prisma.auditLog.findFirst({ where: { action: "feature_flag.update", targetId: FLAG }, orderBy: { createdAt: "desc" } });
    assert.ok(audit);
  });

  it("rejects malformed flag keys", async () => {
    await assert.rejects(() => setFlag("Bad Key!", { enabled: true }, auth), ControlValidationError);
  });

  it("lists three banner slots, empty by default", async () => {
    const banners = await listBanners();
    assert.deepStrictEqual(banners.map((b) => b.audience), ["ALL", "AUTHENTICATED", "ANONYMOUS"]);
    assert.ok(banners.every((b) => !b.enabled && b.message === ""));
  });

  it("shows each banner only to its audience", async () => {
    await setBanner("ALL", { enabled: true, message: "Maintenance tonight" }, auth);
    await setBanner("AUTHENTICATED", { enabled: true, message: "Welcome back" }, auth);
    await setBanner("ANONYMOUS", { enabled: true, message: "Sign up free" }, auth);

    const out = await getPublicSiteState(false);
    assert.deepStrictEqual(out.banners.map((b) => b.audience).sort(), ["ALL", "ANONYMOUS"]);

    const inState = await getPublicSiteState(true);
    assert.deepStrictEqual(inState.banners.map((b) => b.audience).sort(), ["ALL", "AUTHENTICATED"]);
  });

  it("hides a disabled banner and refuses to enable an empty one", async () => {
    await setBanner("ALL", { enabled: false, message: "Maintenance tonight" }, auth);
    const state = await getPublicSiteState(true);
    assert.ok(!state.banners.some((b) => b.audience === "ALL"));

    await assert.rejects(() => setBanner("ALL", { enabled: true, message: "  " }, auth), ControlValidationError);
  });

  it("rejects an unknown audience and over-long messages", async () => {
    assert.throws(() => parseAudience("EVERYONE"), ControlValidationError);
    await assert.rejects(() => setBanner("ALL", { enabled: true, message: "x".repeat(501) }, auth), ControlValidationError);
  });
});
