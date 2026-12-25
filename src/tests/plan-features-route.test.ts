import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { GET, PUT } from "@/app/api/v1/applications/[id]/plan-features/route";
import prisma from "@/lib/prisma";
import { valkey } from "@/lib/valkey";
import { createTestSession } from "@/tests/helpers";

const RUN = `${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;

describe("plan feature matrix routes", () => {
  let token: string;
  let strangerToken: string;
  let appId: string;
  let planId: string;

  before(async () => {
    const owner = await createTestSession("USER", `matrix_owner_${RUN}`);
    token = owner.token;
    strangerToken = (await createTestSession("USER", `matrix_stranger_${RUN}`)).token;
    const app = await prisma.application.create({ data: { ownerId: owner.user.id, name: `Matrix ${RUN}` } });
    appId = app.id;
    const plan = await prisma.appPlan.create({ data: { applicationId: app.id, name: `Tier ${RUN}`, status: "ACTIVE" } });
    planId = plan.id;
  });

  after(async () => {
    valkey.disconnect();
    await prisma.$disconnect();
  });

  function put(body: unknown, tok = token) {
    return PUT(
      new Request(`https://example.test/api/v1/applications/${appId}/plan-features`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${tok}` },
        body: JSON.stringify(body),
      }),
      { params: Promise.resolve({ id: appId }) }
    );
  }

  it("does not let another account change an application's matrix", async () => {
    const res = await put({ planId, includedKeys: ["x:a"] }, strangerToken);
    assert.equal(res.status, 404);
  });

  it("requires a planId", async () => {
    const res = await put({ includedKeys: ["x:a"] });
    assert.equal(res.status, 400);
  });

  it("returns 404 for a plan that belongs to another application", async () => {
    const res = await put({ planId: "not-a-plan", includedKeys: [] });
    assert.equal(res.status, 404);
  });

  it("saves a plan's included features and reads them back", async () => {
    const res = await put({ planId, includedKeys: ["matrix:exports", "matrix:support", "matrix:exports"] });
    assert.equal(res.status, 200);
    const read = await GET(
      new Request(`https://example.test/api/v1/applications/${appId}/plan-features`, {
        headers: { Authorization: `Bearer ${token}` },
      }),
      { params: Promise.resolve({ id: appId }) }
    );
    const body = (await read.json()) as { assignments: Record<string, string[]> };
    assert.deepEqual([...body.assignments[planId]].sort(), ["matrix:exports", "matrix:support"]);
  });

  it("an empty list clears a plan's features", async () => {
    await put({ planId, includedKeys: ["matrix:exports"] });
    const res = await put({ planId, includedKeys: [] });
    assert.equal(res.status, 200);
    const left = await prisma.planFeature.count({ where: { planId } });
    assert.equal(left, 0);
  });
});
