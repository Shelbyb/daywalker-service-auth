import { describe, it, before } from "node:test";
import assert from "node:assert";
import crypto from "node:crypto";
import prisma from "@/lib/prisma";
import { checkServiceQuota } from "@/lib/service-quota";
import { generateApiToken } from "@/lib/token";
import { POST as validateRoute } from "@/app/api/v1/tokens/validate/route";

const RUN = `${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;

async function makeUser(label: string) {
  return prisma.user.create({
    data: { email: `quota_${label}_${RUN}@test.com`, passwordHash: "x", emailVerifiedAt: new Date() },
  });
}

async function makeToken(userId: string, serviceId: string, label: string) {
  return prisma.apiToken.create({
    data: { name: label, keyPrefix: "tst", tokenHash: `hash_${label}_${RUN}`, userId, serviceId },
  });
}

async function logUsage(tokenId: string, serviceId: string, statusCode: number, timestamp = new Date()) {
  return prisma.tokenUsageLog.create({ data: { tokenId, serviceId, statusCode, timestamp } });
}

describe("checkServiceQuota", () => {
  let owner: { id: string };
  let subscriber: { id: string };
  let other: { id: string };
  let application: { id: string };
  let service: { id: string; name: string; applicationId: string | null };
  let unlinked: { id: string; name: string; applicationId: string | null };

  before(async () => {
    owner = await makeUser("owner");
    subscriber = await makeUser("sub");
    other = await makeUser("other");
    application = await prisma.application.create({ data: { ownerId: owner.id, name: `Quota app ${RUN}` } });
    service = await prisma.service.create({
      data: { name: `Quota svc ${RUN}`, slug: `quota-svc-${RUN}`, applicationId: application.id },
    });
    unlinked = await prisma.service.create({ data: { name: `Unlinked ${RUN}`, slug: `unlinked-${RUN}` } });
  });

  async function planWith(limits: { monthlyRequests?: number | null; requestsPerHour?: number | null }, name: string) {
    return prisma.appPlan.create({
      data: {
        applicationId: application.id,
        name: `${name} ${RUN}`,
        monthlyRequests: limits.monthlyRequests ?? null,
        requestsPerHour: limits.requestsPerHour ?? null,
        status: "ACTIVE",
      },
    });
  }

  async function subscribe(userId: string, planId: string, status: "ACTIVE" | "PENDING_PAYMENT" = "ACTIVE") {
    return prisma.appSubscription.create({
      data: { userId, applicationId: application.id, planId, status },
    });
  }

  it("does not enforce services that aren't linked to an application", async () => {
    const decision = await checkServiceQuota(unlinked, subscriber.id);
    assert.deepStrictEqual(decision, { ok: true });
  });

  it("denies a linked service when the owner has no subscription", async () => {
    const decision = await checkServiceQuota(service, subscriber.id);
    assert.strictEqual(decision.ok, false);
    if (!decision.ok) assert.strictEqual(decision.code, "NO_SUBSCRIPTION");
  });

  it("denies a linked service while the subscription is still pending payment", async () => {
    const pendingUser = await makeUser("pending");
    const plan = await planWith({ monthlyRequests: 10 }, "Pending");
    await subscribe(pendingUser.id, plan.id, "PENDING_PAYMENT");
    const decision = await checkServiceQuota(service, pendingUser.id);
    assert.strictEqual(decision.ok, false);
    if (!decision.ok) assert.strictEqual(decision.code, "NO_SUBSCRIPTION");
  });

  it("allows an unlimited plan", async () => {
    const user = await makeUser("unlimited");
    const plan = await planWith({}, "Unlimited");
    await subscribe(user.id, plan.id);
    const decision = await checkServiceQuota(service, user.id);
    assert.deepStrictEqual(decision, { ok: true });
  });

  it("blocks once the monthly request limit is reached, counting only successful calls", async () => {
    const user = await makeUser("monthly");
    const token = await makeToken(user.id, service.id, "monthly");
    const plan = await planWith({ monthlyRequests: 2 }, "Monthly");
    await subscribe(user.id, plan.id);

    await logUsage(token.id, service.id, 200);
    await logUsage(token.id, service.id, 403); // denied requests don't count
    assert.deepStrictEqual(await checkServiceQuota(service, user.id), { ok: true });

    await logUsage(token.id, service.id, 200);
    const decision = await checkServiceQuota(service, user.id);
    assert.strictEqual(decision.ok, false);
    if (!decision.ok) {
      assert.strictEqual(decision.code, "QUOTA_EXCEEDED");
      assert.strictEqual(decision.status, 429);
    }
  });

  it("applies the hourly limit to a rolling hour and ignores older calls", async () => {
    const user = await makeUser("hourly");
    const token = await makeToken(user.id, service.id, "hourly");
    const plan = await planWith({ requestsPerHour: 1 }, "Hourly");
    await subscribe(user.id, plan.id);

    await logUsage(token.id, service.id, 200, new Date(Date.now() - 2 * 60 * 60 * 1000));
    assert.deepStrictEqual(await checkServiceQuota(service, user.id), { ok: true });

    await logUsage(token.id, service.id, 200);
    const decision = await checkServiceQuota(service, user.id);
    assert.strictEqual(decision.ok, false);
    if (!decision.ok) assert.match(decision.message, /Hourly request limit/);
  });

  it("counts only the subscriber's own tokens", async () => {
    const user = await makeUser("scoped");
    const plan = await planWith({ monthlyRequests: 1 }, "Scoped");
    await subscribe(user.id, plan.id);
    const otherToken = await makeToken(other.id, service.id, "scoped_other");
    await logUsage(otherToken.id, service.id, 200);
    assert.deepStrictEqual(await checkServiceQuota(service, user.id), { ok: true });
  });

  it("returns 403 NO_SUBSCRIPTION from the validate endpoint, then 429 once the plan's limit is used", async () => {
    const user = await makeUser("endpoint");
    const generated = await generateApiToken();
    await prisma.apiToken.create({
      data: { name: `endpoint ${RUN}`, keyPrefix: generated.keyPrefix, tokenHash: generated.tokenHash, userId: user.id, serviceId: service.id },
    });
    const call = () =>
      validateRoute(
        new Request("https://auth.daywalker.dev/api/v1/tokens/validate", {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-Forwarded-For": "203.0.113.50" },
          body: JSON.stringify({ token: generated.rawToken }),
        })
      );

    const denied = await call();
    assert.strictEqual(denied.status, 403);
    assert.strictEqual((await denied.json()).error, "NO_SUBSCRIPTION");

    const plan = await planWith({ monthlyRequests: 1 }, "Endpoint");
    await subscribe(user.id, plan.id);
    const token = await prisma.apiToken.findFirstOrThrow({ where: { tokenHash: generated.tokenHash } });
    await logUsage(token.id, service.id, 200);

    const limited = await call();
    assert.strictEqual(limited.status, 429);
    assert.strictEqual((await limited.json()).error, "QUOTA_EXCEEDED");
  });
});
