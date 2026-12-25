import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { PATCH } from "@/app/api/v1/applications/[id]/plans/[planId]/route";
import prisma from "@/lib/prisma";
import { valkey } from "@/lib/valkey";
import { createTestSession } from "@/tests/helpers";

const RUN = `${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;

describe("PATCH /api/v1/applications/:id/plans/:planId (archive)", () => {
  let token: string;
  let appId: string;
  let otherAppId: string;
  let planId: string;
  let otherPlanId: string;

  before(async () => {
    const owner = await createTestSession("USER", `archive_owner_${RUN}`);
    token = owner.token;
    const app = await prisma.application.create({ data: { ownerId: owner.user.id, name: `Archive ${RUN}` } });
    appId = app.id;
    const plan = await prisma.appPlan.create({
      data: { applicationId: app.id, name: `Default ${RUN}`, status: "ACTIVE", isDefault: true },
    });
    planId = plan.id;
    const other = await prisma.application.create({ data: { ownerId: owner.user.id, name: `Other ${RUN}` } });
    otherAppId = other.id;
    const otherPlan = await prisma.appPlan.create({
      data: { applicationId: other.id, name: `Elsewhere ${RUN}`, status: "ACTIVE" },
    });
    otherPlanId = otherPlan.id;
  });

  after(async () => {
    valkey.disconnect();
    await prisma.$disconnect();
  });

  function patch(id: string, pid: string, body: unknown) {
    return PATCH(
      new Request(`https://example.test/api/v1/applications/${id}/plans/${pid}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify(body),
      }),
      { params: Promise.resolve({ id, planId: pid }) }
    );
  }

  it("rejects a status other than ACTIVE or REVOKED", async () => {
    const res = await patch(appId, planId, { status: "DELETED" });
    assert.equal(res.status, 400);
  });

  it("archiving a plan clears its default flag, so signups stop landing on it", async () => {
    const res = await patch(appId, planId, { status: "REVOKED" });
    assert.equal(res.status, 200);
    const saved = await prisma.appPlan.findUnique({ where: { id: planId }, select: { status: true, isDefault: true } });
    assert.equal(saved?.status, "REVOKED");
    assert.equal(saved?.isDefault, false);
  });

  it("restoring a plan sets it back to ACTIVE", async () => {
    const res = await patch(appId, planId, { status: "ACTIVE" });
    assert.equal(res.status, 200);
    const saved = await prisma.appPlan.findUnique({ where: { id: planId }, select: { status: true } });
    assert.equal(saved?.status, "ACTIVE");
  });

  it("does not find a plan that belongs to another application", async () => {
    const res = await patch(appId, otherPlanId, { status: "REVOKED" });
    assert.equal(res.status, 404);
    const untouched = await prisma.appPlan.findUnique({ where: { id: otherPlanId }, select: { status: true } });
    assert.equal(untouched?.status, "ACTIVE");
  });
});
