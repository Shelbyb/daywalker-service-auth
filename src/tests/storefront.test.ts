import { describe, it, before } from "node:test";
import assert from "node:assert";
import prisma from "@/lib/prisma";
import { getStorefront, normalizeBranding } from "@/lib/storefront";
import { createTestSession } from "./helpers";
import { GET as storefrontRoute } from "@/app/api/v1/apps/[uuid]/storefront/route";
import { PUT as brandingRoute } from "@/app/api/v1/applications/[id]/branding/route";

describe("Branding validation", () => {
  it("accepts 6-digit hex colors and an https logo", () => {
    const r = normalizeBranding({ primaryColor: "#1f2937", accentColor: "#2563EB", logoUrl: "https://cdn.example.com/logo.png", displayName: " Acme " });
    assert.ok(r.ok);
    assert.strictEqual(r.value.displayName, "Acme");
    assert.strictEqual(r.value.logoUrl, "https://cdn.example.com/logo.png");
  });

  it("rejects CSS injection and non-hex colors", () => {
    assert.strictEqual(normalizeBranding({ primaryColor: "red" }).ok, false);
    assert.strictEqual(normalizeBranding({ primaryColor: "#fff;background:url(x)" }).ok, false);
  });

  it("rejects non-https logos, including script URLs", () => {
    assert.strictEqual(normalizeBranding({ logoUrl: "http://cdn.example.com/a.png" }).ok, false);
    assert.strictEqual(normalizeBranding({ logoUrl: "javascript:alert(1)" }).ok, false);
    assert.strictEqual(normalizeBranding({ logoUrl: "not a url" }).ok, false);
  });
});

describe("Storefront payload and routes", () => {
  let owner: Awaited<ReturnType<typeof createTestSession>>;
  let stranger: Awaited<ReturnType<typeof createTestSession>>;
  let appUuid: string;
  let appId: string;

  before(async () => {
    owner = await createTestSession("USER", "sfowner");
    stranger = await createTestSession("USER", "sfstranger");
    const app = await prisma.application.create({ data: { ownerId: owner.user.id, name: "Storefront App", description: "Public blurb" } });
    appUuid = app.uuid;
    appId = app.id;
    await prisma.appPlan.create({ data: { applicationId: app.id, name: "Free", isDefault: true } });
    await prisma.appPlan.create({ data: { applicationId: app.id, name: "Pro", monthlyPriceCents: 1000, annualPriceCents: 10000, trialDays: 14 } });
    await prisma.appPlan.create({ data: { applicationId: app.id, name: "Retired", monthlyPriceCents: 500, status: "REVOKED" } });
  });

  it("lists only active plans, with annual savings, and no owner or credential data", async () => {
    const sf = await getStorefront(appUuid);
    assert.ok(sf);
    const names = sf.plans.map((p) => p.name);
    assert.ok(!names.includes("Retired"), "archived plans are hidden");
    const pro = sf.plans.find((p) => p.name === "Pro");
    assert.strictEqual(pro?.annualSavingsPercent, 17);
    const json = JSON.stringify(sf);
    assert.ok(!json.includes(owner.user.email), "owner email is never exposed");
    assert.ok(!json.includes(owner.user.id), "owner id is never exposed");
  });

  it("returns 404 for a revoked application", async () => {
    const revoked = await prisma.application.create({ data: { ownerId: owner.user.id, name: "Gone", status: "REVOKED" } });
    assert.strictEqual(await getStorefront(revoked.uuid), null);
  });

  it("serves the storefront publicly with CORS for embedding", async () => {
    const res = await storefrontRoute(new Request("https://auth.daywalker.dev/x"), { params: Promise.resolve({ uuid: appUuid }) });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.headers.get("Access-Control-Allow-Origin"), "*");
  });

  it("lets the owner set branding, but not a stranger", async () => {
    const put = (token: string) =>
      brandingRoute(
        new Request("https://auth.daywalker.dev/api/v1/applications/x/branding", {
          method: "PUT",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({ displayName: "Acme", primaryColor: "#112233" }),
        }),
        { params: Promise.resolve({ id: appId }) }
      );
    assert.strictEqual((await put(stranger.token)).status, 404);
    const ok = await put(owner.token);
    assert.strictEqual(ok.status, 200);
    const sf = await getStorefront(appUuid);
    assert.strictEqual(sf?.branding.displayName, "Acme");
    assert.strictEqual(sf?.branding.primaryColor, "#112233");
  });
});
