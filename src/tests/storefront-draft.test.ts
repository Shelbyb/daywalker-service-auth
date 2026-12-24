import { describe, it, before, after } from "node:test";
import assert from "node:assert";
import { prisma } from "@/lib/prisma";
import { createTestSession } from "./helpers";
import { getOrCreateDraft, saveDraft, publishDraft, setDraftLogo } from "@/lib/storefront-draft";

describe("storefront draft", () => {
  let appId = "";
  let ownerId = "";

  before(async () => {
    const { user } = await createTestSession("USER", "draft");
    ownerId = user.id;
    const app = await prisma.application.create({ data: { ownerId, name: `Draft shop ${Date.now()}` } });
    appId = app.id;
  });

  after(async () => {
    await prisma.application.delete({ where: { id: appId } }).catch(() => {});
  });

  const feature = (key: string, displayName: string) => ({ key, displayName, description: "" });

  it("starts as a copy of the live storefront", async () => {
    const draft = await getOrCreateDraft(appId);
    const app = await prisma.application.findUnique({ where: { id: appId }, select: { name: true } });
    assert.strictEqual(draft.displayName, app?.name);
    assert.deepStrictEqual(draft.features, []);
  });

  it("saves to the draft without changing the live storefront", async () => {
    const result = await saveDraft(appId, {
      displayName: "Draft name",
      primaryColor: "#112233",
      accentColor: "#445566",
      features: [feature("shop:ai", "AI helper")],
    });
    assert.ok(result.ok);
    const live = await prisma.appBranding.findUnique({ where: { applicationId: appId } });
    assert.strictEqual(live, null, "publishing has not happened yet");
    assert.strictEqual(await prisma.applicationFeature.count({ where: { applicationId: appId } }), 0);
  });

  it("rejects invalid colors and leaves the draft as it was", async () => {
    const result = await saveDraft(appId, { displayName: "Bad", primaryColor: "red", accentColor: "#445566", features: [] });
    assert.strictEqual(result.ok, false);
    const draft = await getOrCreateDraft(appId);
    assert.strictEqual(draft.displayName, "Draft name");
  });

  it("keeps a logo in the draft until the draft is published", async () => {
    await setDraftLogo(appId, "https://cdn.example.com/logos/x.png", "data:image/webp;base64,AAAA");
    const live = await prisma.appBranding.findUnique({ where: { applicationId: appId } });
    assert.strictEqual(live, null);
    const draft = await getOrCreateDraft(appId);
    assert.strictEqual(draft.logoUrl, "https://cdn.example.com/logos/x.png");
  });

  it("publishes branding and features to the live storefront", async () => {
    await publishDraft(appId);
    const live = await prisma.appBranding.findUnique({ where: { applicationId: appId } });
    assert.strictEqual(live?.displayName, "Draft name");
    assert.strictEqual(live?.primaryColor, "#112233");
    assert.strictEqual(live?.logoUrl, "https://cdn.example.com/logos/x.png");
    const features = await prisma.applicationFeature.findMany({ where: { applicationId: appId } });
    assert.deepStrictEqual(features.map((f) => [f.key, f.sortOrder]), [["shop:ai", 0]]);
  });

  it("replaces the live features on each publish", async () => {
    await saveDraft(appId, {
      displayName: "Draft name",
      primaryColor: "#112233",
      accentColor: "#445566",
      features: [feature("shop:basic", "Basic"), feature("shop:ai", "AI helper")],
    });
    await publishDraft(appId);
    const features = await prisma.applicationFeature.findMany({ where: { applicationId: appId }, orderBy: { sortOrder: "asc" } });
    assert.deepStrictEqual(features.map((f) => f.key), ["shop:basic", "shop:ai"]);
  });
});
