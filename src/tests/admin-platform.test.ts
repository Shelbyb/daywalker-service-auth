import { describe, it, before } from "node:test";
import assert from "node:assert";
import crypto from "node:crypto";
import prisma from "@/lib/prisma";
import { checkServiceQuota } from "@/lib/service-quota";
import { getPlatformStats, listAllApplications, setApplicationDisabled, ApplicationNotFoundError } from "@/lib/admin-platform";
import type { AuthContext } from "@/lib/auth";

const RUN = `${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;

describe("admin platform controls", () => {
  let admin: { id: string; email: string; name: string | null };
  let owner: { id: string; email: string };
  let subscriber: { id: string };
  let application: { id: string; uuid: string; name: string };
  let service: { id: string; name: string; applicationId: string | null };
  let auth: AuthContext;

  before(async () => {
    admin = await prisma.user.create({
      data: { email: `admin_${RUN}@test.com`, passwordHash: "x", role: "ADMIN", emailVerifiedAt: new Date() },
    });
    owner = await prisma.user.create({
      data: { email: `owner_${RUN}@test.com`, passwordHash: "x", emailVerifiedAt: new Date() },
    });
    subscriber = await prisma.user.create({
      data: { email: `sub_${RUN}@test.com`, passwordHash: "x", emailVerifiedAt: new Date() },
    });
    application = await prisma.application.create({ data: { ownerId: owner.id, name: `Admin app ${RUN}` } });
    const plan = await prisma.appPlan.create({
      data: { applicationId: application.id, name: `Plan ${RUN}`, monthlyRequests: null, requestsPerHour: null, status: "ACTIVE" },
    });
    await prisma.appSubscription.create({
      data: { userId: subscriber.id, applicationId: application.id, planId: plan.id, status: "ACTIVE" },
    });
    service = await prisma.service.create({
      data: { name: `Admin svc ${RUN}`, slug: `admin-svc-${RUN}`, applicationId: application.id },
    });
    auth = { type: "USER", user: { id: admin.id, email: admin.email, name: admin.name, role: "ADMIN" } } as AuthContext;
  });

  it("returns platform counts including the new application", async () => {
    const stats = await getPlatformStats();
    assert.ok(stats.users.total >= 3);
    assert.ok(stats.users.admins >= 1);
    assert.ok(stats.applications.total >= 1);
    assert.ok(stats.subscriptions.active >= 1);
    assert.ok(Array.isArray(stats.audit.recent));
  });

  it("disabling an application blocks its linked services and records an audit entry", async () => {
    const before = await checkServiceQuota(service, subscriber.id);
    assert.strictEqual(before.ok, true);

    const result = await setApplicationDisabled(application.uuid, { disabled: true, reason: "  abuse report  " }, auth);
    assert.strictEqual(result.disabled, true);
    assert.strictEqual(result.disabledReason, "abuse report");

    const denied = await checkServiceQuota(service, subscriber.id);
    assert.strictEqual(denied.ok, false);
    if (!denied.ok) assert.strictEqual(denied.code, "APPLICATION_DISABLED");

    const audit = await prisma.auditLog.findFirst({
      where: { action: "application.disable", targetId: application.uuid },
      orderBy: { createdAt: "desc" },
    });
    assert.ok(audit);
    assert.strictEqual(audit.actorId, admin.id);
  });

  it("lists disabled applications and shows the switch state", async () => {
    const disabled = await listAllApplications({ disabled: true });
    const row = disabled.find((a) => a.uuid === application.uuid);
    assert.ok(row);
    assert.strictEqual(row.disabled, true);
    assert.strictEqual(row.ownerEmail, owner.email);
  });

  it("re-enabling restores access and clears the reason", async () => {
    const result = await setApplicationDisabled(application.uuid, { disabled: false }, auth);
    assert.strictEqual(result.disabled, false);
    assert.strictEqual(result.disabledReason, null);

    const allowed = await checkServiceQuota(service, subscriber.id);
    assert.strictEqual(allowed.ok, true);

    const audit = await prisma.auditLog.findFirst({
      where: { action: "application.enable", targetId: application.uuid },
    });
    assert.ok(audit);
  });

  it("rejects an unknown application", async () => {
    await assert.rejects(
      () => setApplicationDisabled(crypto.randomUUID(), { disabled: true }, auth),
      ApplicationNotFoundError
    );
  });
});
