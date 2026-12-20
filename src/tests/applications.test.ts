import { describe, it, before } from "node:test";
import assert from "node:assert";
import prisma from "@/lib/prisma";
import { generateApiKey, hashApiKey, API_KEY_PREFIX } from "@/lib/applications";
import { createTestSession } from "./helpers";
import { POST as createAppRoute, GET as listAppsRoute } from "@/app/api/v1/applications/route";
import { GET as getAppRoute, PATCH as patchAppRoute } from "@/app/api/v1/applications/[id]/route";
import { POST as createCredRoute } from "@/app/api/v1/applications/[id]/credentials/route";
import { GET as listKeysRoute, POST as createKeyRoute } from "@/app/api/v1/applications/[id]/api-keys/route";
import { DELETE as revokeKeyRoute } from "@/app/api/v1/applications/[id]/api-keys/[keyId]/route";

const BASE = "https://auth.daywalker.dev/api/v1/applications";

const call = (token: string | null, url: string, init: { method?: string; body?: unknown } = {}) =>
  new Request(url, {
    method: init.method ?? "GET",
    headers: {
      "Content-Type": "application/json",
      "X-Forwarded-For": "203.0.113.30",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });

const ctx = (id: string, extra: Record<string, string> = {}): { params: Promise<any> } => ({ params: Promise.resolve({ id, ...extra }) });

describe("API key generation", () => {
  it("generates a prefixed 256-bit key whose stored hash is not the key itself", () => {
    const { apiKey, keyHash, keyPrefix } = generateApiKey();
    assert.ok(apiKey.startsWith(API_KEY_PREFIX));
    assert.ok(apiKey.length >= API_KEY_PREFIX.length + 43, "32 bytes base64url is 43 characters");
    assert.strictEqual(keyHash, hashApiKey(apiKey));
    assert.notStrictEqual(keyHash, apiKey);
    assert.ok(!keyPrefix.includes(apiKey.slice(API_KEY_PREFIX.length + 10)), "display prefix must not reveal the key");
    assert.notStrictEqual(generateApiKey().apiKey, apiKey);
  });
});

describe("Applications, credentials and API keys", () => {
  let owner: Awaited<ReturnType<typeof createTestSession>>;
  let stranger: Awaited<ReturnType<typeof createTestSession>>;
  let admin: Awaited<ReturnType<typeof createTestSession>>;
  let appId: string;

  before(async () => {
    owner = await createTestSession("USER", "appowner");
    stranger = await createTestSession("USER", "appstranger");
    admin = await createTestSession("ADMIN", "appadmin");
  });

  it("lets a user create an application and lists it for them", async () => {
    const res = await createAppRoute(call(owner.token, BASE, { method: "POST", body: { name: "Gig Tracker", description: "Tracks gigs" } }));
    assert.strictEqual(res.status, 201);
    const body = await res.json();
    assert.strictEqual(body.application.name, "Gig Tracker");
    assert.strictEqual(body.application.ownerId, owner.user.id);
    assert.ok(body.application.uuid, "applications get a public UUID");
    appId = body.application.id;

    const list = await (await listAppsRoute(call(owner.token, BASE))).json();
    assert.ok(list.applications.some((a: { id: string }) => a.id === appId));
  });

  it("rejects an invalid application name with 400", async () => {
    const res = await createAppRoute(call(owner.token, BASE, { method: "POST", body: { name: "   " } }));
    assert.strictEqual(res.status, 400);
  });

  it("requires authentication", async () => {
    const res = await createAppRoute(call(null, BASE, { method: "POST", body: { name: "x" } }));
    assert.strictEqual(res.status, 401);
  });

  it("hides another user's application as 404", async () => {
    const res = await getAppRoute(call(stranger.token, `${BASE}/${appId}`), ctx(appId));
    assert.strictEqual(res.status, 404);
    const keys = await createKeyRoute(call(stranger.token, `${BASE}/${appId}/api-keys`, { method: "POST", body: {} }), ctx(appId));
    assert.strictEqual(keys.status, 404);
  });

  it("lets an admin manage any application", async () => {
    const res = await getAppRoute(call(admin.token, `${BASE}/${appId}`), ctx(appId));
    assert.strictEqual(res.status, 200);
  });

  it("updates name and status for the owner", async () => {
    const res = await patchAppRoute(call(owner.token, `${BASE}/${appId}`, { method: "PATCH", body: { name: "Gig Tracker Pro" } }), ctx(appId));
    assert.strictEqual(res.status, 200);
    assert.strictEqual((await res.json()).application.name, "Gig Tracker Pro");

    const bad = await patchAppRoute(call(owner.token, `${BASE}/${appId}`, { method: "PATCH", body: { status: "INACTIVE" } }), ctx(appId));
    assert.strictEqual(bad.status, 400, "status must be ACTIVE or REVOKED");
  });

  it("creates a client credential linked to the application and returns the secret once", async () => {
    const res = await createCredRoute(call(owner.token, `${BASE}/${appId}/credentials`, { method: "POST", body: { name: "Web" } }), ctx(appId));
    assert.strictEqual(res.status, 201);
    const { credential } = await res.json();
    assert.ok(credential.clientId.startsWith("client_live_"));
    assert.ok(credential.clientSecret.startsWith("sec_live_"));

    const stored = await prisma.clientCredential.findUnique({ where: { clientId: credential.clientId } });
    assert.strictEqual(stored?.applicationId, appId);
    assert.ok(stored);
    assert.ok(!stored.clientSecretHash.includes(credential.clientSecret), "only the hash is stored");
  });

  it("creates an API key, shows it once, and stores only its hash", async () => {
    const res = await createKeyRoute(call(owner.token, `${BASE}/${appId}/api-keys`, { method: "POST", body: { name: "Server" } }), ctx(appId));
    assert.strictEqual(res.status, 201);
    const { apiKey } = (await res.json());
    assert.ok(apiKey.apiKey.startsWith(API_KEY_PREFIX));

    const list = await listKeysRoute(call(owner.token, `${BASE}/${appId}/api-keys`), ctx(appId));
    const listed = (await list.json()).apiKeys;
    const row = listed.find((k: { id: string }) => k.id === apiKey.id);
    assert.ok(row, "created key is listed");
    assert.ok(!JSON.stringify(listed).includes(apiKey.apiKey), "list never returns the full key");

    const dbRow = await prisma.apiKey.findUnique({ where: { id: apiKey.id } });
    assert.strictEqual(dbRow?.keyHash, hashApiKey(apiKey.apiKey));
    assert.ok(!JSON.stringify(dbRow).includes(apiKey.apiKey), "full key is not stored anywhere in the row");
  });

  it("revokes an API key permanently and keeps the row for audit", async () => {
    const created = await (await createKeyRoute(call(owner.token, `${BASE}/${appId}/api-keys`, { method: "POST", body: {} }), ctx(appId))).json();
    const res = await revokeKeyRoute(call(owner.token, `${BASE}/${appId}/api-keys/${created.apiKey.id}`, { method: "DELETE" }), ctx(appId, { keyId: created.apiKey.id }));
    assert.strictEqual(res.status, 200);
    const row = await prisma.apiKey.findUnique({ where: { id: created.apiKey.id } });
    assert.strictEqual(row?.status, "REVOKED");
    assert.ok(row?.revokedAt);
  });

  it("returns 404 when revoking a key that belongs to another application", async () => {
    const otherApp = await prisma.application.create({ data: { ownerId: owner.user.id, name: "Other" } });
    const key = await createKeyRoute(call(owner.token, `${BASE}/${otherApp.id}/api-keys`, { method: "POST", body: {} }), ctx(otherApp.id));
    const keyId = (await key.json()).apiKey.id;
    const res = await revokeKeyRoute(call(owner.token, `${BASE}/${appId}/api-keys/${keyId}`, { method: "DELETE" }), ctx(appId, { keyId }));
    assert.strictEqual(res.status, 404);
  });
});
