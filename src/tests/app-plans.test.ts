import { describe, it, before } from "node:test";
import assert from "node:assert";
import prisma from "@/lib/prisma";
import { annualSavingsPercent, evaluateQuota, normalizePlan } from "@/lib/app-plans";
import { createTestSession } from "./helpers";
import { GET as listRoute, POST as createRoute } from "@/app/api/v1/applications/[id]/plans/route";
import { PATCH as patchRoute } from "@/app/api/v1/applications/[id]/plans/[planId]/route";

const base = (extra: Record<string, unknown> = {}) => ({ name: "Pro", monthlyPriceCents: 1000, ...extra });

describe("Plan validation", () => {
  it("accepts a free plan with no annual price or trial", () => {
    const r = normalizePlan({ name: "Free" });
    assert.ok(r.ok);
    assert.strictEqual(r.value.monthlyPriceCents, 0);
    assert.strictEqual(r.value.annualPriceCents, null);
  });

  it("rejects an annual price above twelve months at the monthly rate", () => {
    const r = normalizePlan(base({ annualPriceCents: 12001 }));
    assert.strictEqual(r.ok, false);
  });

  it("rejects a trial or annual price on a free plan", () => {
    assert.strictEqual(normalizePlan({ name: "Free", trialDays: 14 }).ok, false);
    assert.strictEqual(normalizePlan({ name: "Free", annualPriceCents: 100 }).ok, false);
  });

  it("rejects non-integer or negative prices and limits", () => {
    assert.strictEqual(normalizePlan(base({ monthlyPriceCents: 9.99 })).ok, false);
    assert.strictEqual(normalizePlan(base({ monthlyPriceCents: -1 })).ok, false);
    assert.strictEqual(normalizePlan(base({ requestsPerHour: 0 })).ok, false);
    assert.strictEqual(normalizePlan(base({ monthlyRequests: "100" })).ok, false);
  });

  it("treats a null limit as unlimited and de-duplicates features", () => {
    const r = normalizePlan(base({ monthlyRequests: null, features: [" api ", "api", "export"] }));
    assert.ok(r.ok);
    assert.strictEqual(r.value.monthlyRequests, null);
    assert.deepStrictEqual(r.value.features, ["api", "export"]);
  });

  it("rejects unsupported currencies", () => {
    assert.strictEqual(normalizePlan(base({ currency: "eur" })).ok, false);
  });
});

describe("Annual savings", () => {
  it("shows the percentage saved against twelve monthly payments", () => {
    // $10/mo = $120/yr. Annual $100 saves 1/6 = 17%.
    assert.strictEqual(annualSavingsPercent(1000, 10000), 17);
  });

  it("returns null when there is no discount, no annual price, or a free plan", () => {
    assert.strictEqual(annualSavingsPercent(1000, null), null);
    assert.strictEqual(annualSavingsPercent(1000, 12000), null);
    assert.strictEqual(annualSavingsPercent(0, 0), null);
  });
});

describe("Quota evaluation", () => {
  const plan = { monthlyRequests: 1000, requestsPerHour: 50, monthlyUniqueUsers: 100 };

  it("allows usage under every limit", () => {
    assert.deepStrictEqual(evaluateQuota(plan, { monthlyRequests: 999, requestsThisHour: 49, monthlyUniqueUsers: 100 }), { allowed: true });
  });

  it("blocks at the monthly request limit and the hourly limit", () => {
    assert.deepStrictEqual(evaluateQuota(plan, { monthlyRequests: 1000, requestsThisHour: 0, monthlyUniqueUsers: 0 }), { allowed: false, limit: "monthlyRequests" });
    assert.deepStrictEqual(evaluateQuota(plan, { monthlyRequests: 0, requestsThisHour: 50, monthlyUniqueUsers: 0 }), { allowed: false, limit: "requestsPerHour" });
  });

  it("allows exactly the unique-user limit and blocks above it", () => {
    assert.deepStrictEqual(evaluateQuota(plan, { monthlyRequests: 0, requestsThisHour: 0, monthlyUniqueUsers: 100 }), { allowed: true });
    assert.deepStrictEqual(evaluateQuota(plan, { monthlyRequests: 0, requestsThisHour: 0, monthlyUniqueUsers: 101 }), { allowed: false, limit: "monthlyUniqueUsers" });
  });

  it("never blocks on a null limit", () => {
    const unlimited = { monthlyRequests: null, requestsPerHour: null, monthlyUniqueUsers: null };
    assert.deepStrictEqual(evaluateQuota(unlimited, { monthlyRequests: 1e9, requestsThisHour: 1e9, monthlyUniqueUsers: 1e9 }), { allowed: true });
  });
});

describe("Application plan routes", () => {
  let owner: Awaited<ReturnType<typeof createTestSession>>;
  let stranger: Awaited<ReturnType<typeof createTestSession>>;
  let appId: string;
  const BASE = "https://auth.daywalker.dev/api/v1/applications";
  const req = (token: string | null, url: string, method = "GET", body?: unknown) =>
    new Request(url, {
      method,
      headers: { "Content-Type": "application/json", "X-Forwarded-For": "203.0.113.40", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  const ctx = (id: string, planId?: string): { params: Promise<any> } => ({ params: Promise.resolve(planId ? { id, planId } : { id }) });

  before(async () => {
    owner = await createTestSession("USER", "planowner");
    stranger = await createTestSession("USER", "planstranger");
    const app = await prisma.application.create({ data: { ownerId: owner.user.id, name: "Plans App" } });
    appId = app.id;
  });

  it("creates plans with computed annual savings", async () => {
    const res = await createRoute(req(owner.token, `${BASE}/${appId}/plans`, "POST", base({ annualPriceCents: 10000 })), ctx(appId));
    assert.strictEqual(res.status, 201);
    const { plan } = await res.json();
    assert.strictEqual(plan.annualSavingsPercent, 17);
  });

  it("keeps exactly one default plan per application", async () => {
    await createRoute(req(owner.token, `${BASE}/${appId}/plans`, "POST", { name: "Free", isDefault: true }), ctx(appId));
    await createRoute(req(owner.token, `${BASE}/${appId}/plans`, "POST", base({ name: "Team", isDefault: true })), ctx(appId));
    const defaults = await prisma.appPlan.findMany({ where: { applicationId: appId, isDefault: true } });
    assert.strictEqual(defaults.length, 1);
    assert.strictEqual(defaults[0].name, "Team");
  });

  it("validates the merged plan on PATCH, so a price cut cannot break the annual rule", async () => {
    const created = await (await createRoute(req(owner.token, `${BASE}/${appId}/plans`, "POST", base({ name: "Annual", annualPriceCents: 11000 })), ctx(appId))).json();
    const res = await patchRoute(req(owner.token, `${BASE}/${appId}/plans/${created.plan.id}`, "PATCH", { monthlyPriceCents: 500 }), ctx(appId, created.plan.id));
    assert.strictEqual(res.status, 400, "annual 110.00 exceeds 12 × 5.00");
  });

  it("archiving a default plan clears its default flag", async () => {
    const created = await (await createRoute(req(owner.token, `${BASE}/${appId}/plans`, "POST", base({ name: "Starter", isDefault: true })), ctx(appId))).json();
    const res = await patchRoute(req(owner.token, `${BASE}/${appId}/plans/${created.plan.id}`, "PATCH", { status: "REVOKED" }), ctx(appId, created.plan.id));
    assert.strictEqual(res.status, 200);
    const row = await prisma.appPlan.findUnique({ where: { id: created.plan.id } });
    assert.strictEqual(row?.status, "REVOKED");
    assert.strictEqual(row?.isDefault, false);
  });

  it("hides plans from other users as 404 and lists them for the owner", async () => {
    const denied = await listRoute(req(stranger.token, `${BASE}/${appId}/plans`), ctx(appId));
    assert.strictEqual(denied.status, 404);
    const ok = await listRoute(req(owner.token, `${BASE}/${appId}/plans`), ctx(appId));
    assert.strictEqual(ok.status, 200);
    assert.ok((await ok.json()).plans.length >= 3);
  });
});
