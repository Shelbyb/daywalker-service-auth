import { describe, it, before } from "node:test";
import assert from "node:assert";
import { dataStore } from "@/lib/data-store";
import { generateApiToken } from "@/lib/token";
import { deriveServiceStatus, statusToFields, isServiceVisibleTo } from "@/lib/service-status";
import { GET as listServicesRoute } from "@/app/api/v1/services/route";
import { GET as getServiceRoute, PATCH as updateServiceRoute } from "@/app/api/v1/services/[id]/route";
import { POST as createTokenRoute } from "@/app/api/v1/tokens/route";
import { POST as validateRoute } from "@/app/api/v1/tokens/validate/route";
import { createTestSession } from "./helpers";

function authed(url: string, token: string, init: RequestInit = {}) {
  return new Request(url, {
    ...init,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, ...(init.headers ?? {}) },
  });
}

function validate(rawToken: string, serviceSlug: string) {
  return validateRoute(
    new Request("http://localhost/api/v1/tokens/validate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: rawToken, serviceSlug }),
    })
  );
}

async function issueToken(userId: string, serviceId: string) {
  const { rawToken, tokenHash, keyPrefix } = generateApiToken();
  await dataStore.createToken({ name: "stage-test", keyPrefix, tokenHash, userId, serviceId });
  return rawToken;
}

describe("Service status helpers", () => {
  it("derives status with ARCHIVED > DRAFT > TESTING > ACTIVE/INACTIVE precedence", () => {
    assert.strictEqual(deriveServiceStatus({ isActive: true, isArchived: true, stage: "DRAFT" }), "ARCHIVED");
    assert.strictEqual(deriveServiceStatus({ isActive: true, isArchived: false, stage: "DRAFT" }), "DRAFT");
    assert.strictEqual(deriveServiceStatus({ isActive: true, isArchived: false, stage: "TESTING" }), "TESTING");
    assert.strictEqual(deriveServiceStatus({ isActive: false, isArchived: false, stage: "LIVE" }), "INACTIVE");
    assert.strictEqual(deriveServiceStatus({ isActive: true, isArchived: false }), "ACTIVE");
  });

  it("round-trips every status through statusToFields", () => {
    for (const status of ["ACTIVE", "INACTIVE", "ARCHIVED", "DRAFT", "TESTING"] as const) {
      assert.strictEqual(deriveServiceStatus(statusToFields(status)), status);
    }
  });

  it("hides non-LIVE services from non-admins only", () => {
    assert.strictEqual(isServiceVisibleTo({ stage: "DRAFT" }, "USER"), false);
    assert.strictEqual(isServiceVisibleTo({ stage: "TESTING" }, "USER"), false);
    assert.strictEqual(isServiceVisibleTo({ stage: "LIVE" }, "USER"), true);
    assert.strictEqual(isServiceVisibleTo({ stage: "DRAFT" }, "ADMIN"), true);
  });
});

describe("DRAFT and TESTING services", () => {
  let user: { user: any; token: string };
  let admin: { user: any; token: string };
  let live: any;
  let draft: any;
  let testing: any;

  before(async () => {
    user = await createTestSession("USER");
    admin = await createTestSession("ADMIN");
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    live = await dataStore.createService({ name: "Stage Live", slug: `stage-live-${suffix}`, status: "ACTIVE" });
    draft = await dataStore.createService({ name: "Stage Draft", slug: `stage-draft-${suffix}`, status: "DRAFT" });
    testing = await dataStore.createService({ name: "Stage Testing", slug: `stage-testing-${suffix}`, status: "TESTING" });
  });

  it("are listed for admins but not for users", async () => {
    const userIds = ((await (await listServicesRoute(authed("http://localhost/api/v1/services", user.token))).json())
      .services as any[]).map((s) => s.id);
    assert.ok(userIds.includes(live.id));
    assert.ok(!userIds.includes(draft.id), "draft hidden from users");
    assert.ok(!userIds.includes(testing.id), "testing hidden from users");

    const adminServices = (await (await listServicesRoute(authed("http://localhost/api/v1/services", admin.token))).json())
      .services as any[];
    assert.strictEqual(adminServices.find((s) => s.id === draft.id)?.status, "DRAFT");
    assert.strictEqual(adminServices.find((s) => s.id === testing.id)?.status, "TESTING");

    const draftOnly = (await (
      await listServicesRoute(authed("http://localhost/api/v1/services?status=DRAFT", admin.token))
    ).json()).services as any[];
    assert.ok(draftOnly.length > 0 && draftOnly.every((s) => s.status === "DRAFT"));
  });

  it("404 for users on direct lookup and token creation", async () => {
    const params = { params: Promise.resolve({ id: draft.id }) };
    assert.strictEqual((await getServiceRoute(authed(`http://localhost/api/v1/services/${draft.id}`, user.token), params)).status, 404);
    assert.strictEqual((await getServiceRoute(authed(`http://localhost/api/v1/services/${draft.id}`, admin.token), params)).status, 200);

    const res = await createTokenRoute(
      authed("http://localhost/api/v1/tokens", user.token, {
        method: "POST",
        body: JSON.stringify({ name: "sneaky", serviceId: testing.id }),
      })
    );
    assert.strictEqual(res.status, 404);
  });

  it("DRAFT never validates, even for admin tokens", async () => {
    const raw = await issueToken(admin.user.id, draft.id);
    const res = await validate(raw, draft.slug);
    assert.strictEqual(res.status, 403);
    assert.match((await res.json()).message, /draft/i);
  });

  it("TESTING validates only for admin-owned tokens", async () => {
    const userRaw = await issueToken(user.user.id, testing.id);
    const userRes = await validate(userRaw, testing.slug);
    assert.strictEqual(userRes.status, 403);
    assert.match((await userRes.json()).message, /testing/i);

    const adminRaw = await issueToken(admin.user.id, testing.id);
    const adminRes = await validate(adminRaw, testing.slug);
    assert.strictEqual(adminRes.status, 200);
    assert.strictEqual(adminRes.headers.get("X-Service-Stage"), "testing");
    const body = await adminRes.json();
    assert.strictEqual(body.valid, true);
    assert.strictEqual(body.stage, "testing");
  });

  it("stay editable and become visible once published", async () => {
    const params = { params: Promise.resolve({ id: draft.id }) };
    const rename = await updateServiceRoute(
      authed(`http://localhost/api/v1/services/${draft.id}`, admin.token, {
        method: "PATCH",
        body: JSON.stringify({ description: "edited while in draft" }),
      }),
      params
    );
    assert.strictEqual(rename.status, 200, "drafts are not treated as deactivated");

    const bad = await updateServiceRoute(
      authed(`http://localhost/api/v1/services/${draft.id}`, admin.token, {
        method: "PATCH",
        body: JSON.stringify({ status: "PUBLISHED" }),
      }),
      params
    );
    assert.strictEqual(bad.status, 400);

    const publish = await updateServiceRoute(
      authed(`http://localhost/api/v1/services/${draft.id}`, admin.token, {
        method: "PATCH",
        body: JSON.stringify({ status: "ACTIVE" }),
      }),
      params
    );
    assert.strictEqual(publish.status, 200);
    assert.strictEqual((await publish.json()).service.status, "ACTIVE");
    assert.strictEqual((await getServiceRoute(authed(`http://localhost/api/v1/services/${draft.id}`, user.token), params)).status, 200);
  });
});
