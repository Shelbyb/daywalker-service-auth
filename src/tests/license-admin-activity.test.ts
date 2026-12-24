import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import prisma from "../lib/prisma";
import { setSecretsProvider, SECRET_NAMES } from "../lib/secrets";
import { MemorySecrets } from "../lib/secrets/memory";
import { createTestSession } from "./helpers";
import { GET as listActivity } from "../app/api/v1/admin/license-activity/route";
import { POST as introspectRoute } from "../app/api/v1/admin/license-introspect/route";

const BASE = "https://platform.example.com";

function signingJwks() {
  const { privateKey } = crypto.generateKeyPairSync("ed25519");
  const jwk = privateKey.export({ format: "jwk" }) as Record<string, unknown>;
  return JSON.stringify([{ kid: "test-kid", status: "active", privateJwk: { kty: "OKP", crv: "Ed25519", x: jwk.x, d: jwk.d } }]);
}

function get(path: string, token: string) {
  return new Request(`${BASE}${path}`, { method: "GET", headers: { authorization: `Bearer ${token}`, origin: BASE } });
}
function post(path: string, token: string, body: unknown) {
  return new Request(`${BASE}${path}`, { method: "POST", headers: { authorization: `Bearer ${token}`, origin: BASE, "content-type": "application/json" }, body: JSON.stringify(body) });
}

let accountId = "";
let endpointId = "";
const secretPayload = "SECRET-PAYLOAD-MUST-NOT-LEAK";

describe("license admin activity and token check", () => {
  before(async () => {
    setSecretsProvider(
      new MemorySecrets({
        [SECRET_NAMES.licenseSigningKeys]: signingJwks(),
        [SECRET_NAMES.licenseWebhookKey]: crypto.randomBytes(32).toString("base64url"),
        [SECRET_NAMES.licenseKeyPepper]: crypto.randomBytes(32).toString("base64url"),
      })
    );
    accountId = crypto.randomUUID();
    endpointId = crypto.randomUUID();
    await prisma.licenseAccount.create({ data: { id: accountId, name: "Activity account" } });
    await prisma.licenseWebhookEndpoint.create({ data: { id: endpointId, accountId, url: "https://hooks.example.com/a", secretEnc: "not-used-here" } });
    const base = Date.UTC(2026, 0, 1);
    for (let i = 0; i < 3; i++) {
      await prisma.licenseWebhookDelivery.create({
        data: {
          id: crypto.randomUUID(),
          endpointId,
          eventId: `evt_${i}`,
          type: "license.updated",
          payload: { secret: secretPayload, i },
          attempts: i === 0 ? 0 : i,
          deliveredAt: i === 2 ? new Date(base) : null,
          lastError: i === 1 ? "HTTP 500" : null,
          createdAt: new Date(base + i * 1000),
        },
      });
      await prisma.licenseInboundWebhookEvent.create({ data: { id: crypto.randomUUID(), accountId, eventId: `in_${i}`, receivedAt: new Date(base + i * 1000) } });
      await prisma.licenseAuditEvent.create({ data: { id: crypto.randomUUID(), accountId, type: "license.activated", ip: "203.0.113.5", createdAt: new Date(base + i * 1000) } });
    }
  });

  after(async () => {
    setSecretsProvider(null);
    await prisma.licenseWebhookDelivery.deleteMany({ where: { endpointId } });
    await prisma.licenseWebhookEndpoint.deleteMany({ where: { accountId } });
    await prisma.licenseInboundWebhookEvent.deleteMany({ where: { accountId } });
    await prisma.licenseAuditEvent.deleteMany({ where: { accountId } });
    await prisma.licenseAccount.deleteMany({ where: { id: accountId } });
  });

  it("lists deliveries with status and last error, and never the payload", async () => {
    const { token } = await createTestSession("ADMIN");
    const res = await listActivity(get(`/api/v1/admin/license-activity?kind=deliveries&accountId=${accountId}`, token));
    assert.equal(res.status, 200);
    const text = await res.text();
    assert.ok(!text.includes(secretPayload), "payload must not be returned");
    const body = JSON.parse(text) as { items: Array<{ status: string; detail: { last_error: string | null } }> };
    assert.equal(body.items.length, 3);
    // Newest first: the third delivery was sent, the second is retrying, the first has never been tried.
    assert.deepEqual(body.items.map((i) => i.status), ["delivered", "retrying", "pending"]);
    assert.ok(body.items.some((i) => i.detail.last_error === "HTTP 500"));
  });

  it("pages inbound events and audit events without repeats", async () => {
    const { token } = await createTestSession("ADMIN");
    for (const kind of ["inbound", "audit"] as const) {
      const seen: string[] = [];
      let cursor: string | null = null;
      do {
        const qs = `kind=${kind}&limit=2&accountId=${accountId}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;
        const res = await listActivity(get(`/api/v1/admin/license-activity?${qs}`, token));
        assert.equal(res.status, 200);
        const body = (await res.json()) as { items: Array<{ id: string }>; nextCursor: string | null };
        seen.push(...body.items.map((i) => i.id));
        cursor = body.nextCursor;
      } while (cursor);
      assert.equal(new Set(seen).size, 3, `${kind}: every row once`);
    }
  });

  it("refuses a missing account, an unknown kind, and a foreign cursor", async () => {
    const { token } = await createTestSession("ADMIN");
    assert.equal((await listActivity(get(`/api/v1/admin/license-activity?kind=audit`, token))).status, 400);
    assert.equal((await listActivity(get(`/api/v1/admin/license-activity?kind=secrets&accountId=${accountId}`, token))).status, 400);
    assert.equal((await listActivity(get(`/api/v1/admin/license-activity?kind=audit&accountId=${accountId}&cursor=bad`, token))).status, 400);
  });

  it("token check refuses a token that is not an entitlement", async () => {
    const { token } = await createTestSession("ADMIN");
    const res = await introspectRoute(post("/api/v1/admin/license-introspect", token, { accountId, entitlement: "not.a.token" }));
    assert.equal(res.status, 401);
  });

  it("token check needs an account and a token", async () => {
    const { token } = await createTestSession("ADMIN");
    assert.equal((await introspectRoute(post("/api/v1/admin/license-introspect", token, { entitlement: "x" }))).status, 400);
    assert.equal((await introspectRoute(post("/api/v1/admin/license-introspect", token, { accountId }))).status, 400);
  });
});
