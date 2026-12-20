import { describe, it, before } from "node:test";
import assert from "node:assert";
import crypto from "node:crypto";
import prisma from "@/lib/prisma";
import { createTestSession } from "./helpers";
import { PUT } from "@/app/api/v1/applications/[id]/service/route";

const RUN = crypto.randomBytes(3).toString("hex");

function put(appId: string, body: unknown, token?: string) {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  return PUT(
    new Request(`http://localhost/api/v1/applications/${appId}/service`, { method: "PUT", headers, body: JSON.stringify(body) }),
    { params: Promise.resolve({ id: appId }) }
  );
}

describe("PUT /api/v1/applications/:id/service", () => {
  let admin: { user: { id: string }; token: string };
  let customer: { user: { id: string }; token: string };
  let appA: { id: string };
  let appB: { id: string };
  let service: { id: string };

  before(async () => {
    admin = await createTestSession("ADMIN", `link_admin_${RUN}`);
    customer = await createTestSession("USER", `link_customer_${RUN}`);
    appA = await prisma.application.create({ data: { ownerId: customer.user.id, name: `Link A ${RUN}` } });
    appB = await prisma.application.create({ data: { ownerId: customer.user.id, name: `Link B ${RUN}` } });
    service = await prisma.service.create({ data: { name: `Link svc ${RUN}`, slug: `link-svc-${RUN}` } });
  });

  it("refuses an anonymous caller", async () => {
    const res = await put(appA.id, { serviceId: service.id });
    assert.strictEqual(res.status, 401);
  });

  it("refuses a non-admin owner, even for their own application", async () => {
    const res = await put(appA.id, { serviceId: service.id }, customer.token);
    assert.strictEqual(res.status, 403);
    const row = await prisma.service.findUniqueOrThrow({ where: { id: service.id } });
    assert.strictEqual(row.applicationId, null);
  });

  it("returns 404 for an unknown application", async () => {
    const res = await put(crypto.randomUUID(), { serviceId: service.id }, admin.token);
    assert.strictEqual(res.status, 404);
  });

  it("rejects a malformed serviceId", async () => {
    const res = await put(appA.id, { serviceId: 42 }, admin.token);
    assert.strictEqual(res.status, 400);
  });

  it("links a service for an administrator and refuses to move it to a second application", async () => {
    const linked = await put(appA.id, { serviceId: service.id }, admin.token);
    assert.strictEqual(linked.status, 200);
    assert.strictEqual((await prisma.service.findUniqueOrThrow({ where: { id: service.id } })).applicationId, appA.id);

    const conflict = await put(appB.id, { serviceId: service.id }, admin.token);
    assert.strictEqual(conflict.status, 409);
    assert.strictEqual((await prisma.service.findUniqueOrThrow({ where: { id: service.id } })).applicationId, appA.id);
  });

  it("unlinks every service from an application when serviceId is null", async () => {
    const res = await put(appA.id, { serviceId: null }, admin.token);
    assert.strictEqual(res.status, 200);
    assert.strictEqual((await prisma.service.findUniqueOrThrow({ where: { id: service.id } })).applicationId, null);
  });
});
