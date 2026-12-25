import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { GET } from "@/app/api/v1/apps/[uuid]/subscriptions/route";
import prisma from "@/lib/prisma";
import { createTestSession } from "@/tests/helpers";

const RUN = `${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;

function get(uuid: string, token?: string) {
  return GET(
    new Request(`https://example.test/api/v1/apps/${uuid}/subscriptions`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    }),
    { params: Promise.resolve({ uuid }) }
  );
}

describe("GET /api/v1/apps/:uuid/subscriptions", () => {
  let appUuid: string;
  let buyerA: { user: { id: string }; token: string };
  let buyerB: { user: { id: string }; token: string };

  before(async () => {
    buyerA = await createTestSession("USER", `buyera_${RUN}`);
    buyerB = await createTestSession("USER", `buyerb_${RUN}`);
    const owner = await createTestSession("USER", `orders_owner_${RUN}`);
    const application = await prisma.application.create({ data: { ownerId: owner.user.id, name: `Orders ${RUN}` } });
    appUuid = application.uuid;
    const plan = await prisma.appPlan.create({
      data: { applicationId: application.id, name: `Pro ${RUN}`, status: "ACTIVE" },
    });
    await prisma.appSubscription.create({
      data: { userId: buyerA.user.id, applicationId: application.id, planId: plan.id, status: "ACTIVE" },
    });
    await prisma.appSubscription.create({
      data: { userId: buyerB.user.id, applicationId: application.id, planId: plan.id, status: "CANCELED" },
    });
  });

  after(async () => {
    await prisma.$disconnect();
  });

  it("refuses a request with no session, before any data is read", async () => {
    const res = await get(appUuid);
    assert.equal(res.status, 401);
  });

  it("returns only the signed-in buyer's own subscriptions", async () => {
    const res = await get(appUuid, buyerA.token);
    assert.equal(res.status, 200);
    const body = (await res.json()) as { subscriptions: Array<{ status: string; plan: { name: string } }> };
    assert.equal(body.subscriptions.length, 1);
    assert.equal(body.subscriptions[0].status, "ACTIVE");
    assert.match(body.subscriptions[0].plan.name, /^Pro /);
  });

  it("shows another buyer their own, separate status", async () => {
    const res = await get(appUuid, buyerB.token);
    const body = (await res.json()) as { subscriptions: Array<{ status: string }> };
    assert.deepEqual(body.subscriptions.map((s) => s.status), ["CANCELED"]);
  });

  it("returns 404 for a disabled application, even to its own buyer", async () => {
    const owner = await createTestSession("USER", `disabled_owner_${RUN}`);
    const buyer = await createTestSession("USER", `disabled_buyer_${RUN}`);
    const app = await prisma.application.create({
      data: { ownerId: owner.user.id, name: `Disabled ${RUN}`, disabledAt: new Date() },
    });
    const plan = await prisma.appPlan.create({ data: { applicationId: app.id, name: `Off ${RUN}`, status: "ACTIVE" } });
    await prisma.appSubscription.create({
      data: { userId: buyer.user.id, applicationId: app.id, planId: plan.id, status: "ACTIVE" },
    });
    const res = await get(app.uuid, buyer.token);
    assert.equal(res.status, 404);
  });

  it("returns 404 for an application that does not exist", async () => {
    const res = await get("00000000-0000-0000-0000-000000000000", buyerA.token);
    assert.equal(res.status, 404);
  });
});
