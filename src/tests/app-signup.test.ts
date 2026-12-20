import { describe, it, before, after } from "node:test";
import assert from "node:assert";
import { prisma } from "@/lib/prisma";
import { captureEmailsForTests } from "@/lib/email/mailer";
import { isSignupEnabled, setSignupEnabled } from "@/lib/signup";
import { APP_SIGNUP_UNAVAILABLE, resolveApplicationSignup } from "@/lib/app-signup";
import { POST as signupRoute } from "@/app/api/v1/auth/signup/route";
import { dataStore } from "@/lib/data-store";

const PASSWORD = "Correct-Horse-Battery-9";
let ipCounter = 0;

function json(body: unknown) {
  return new Request("http://localhost/api/v1/auth/signup", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-real-ip": `10.77.${Math.floor(ipCounter / 250)}.${ipCounter++ % 250}`,
    },
    body: JSON.stringify(body),
  });
}

const uniqueEmail = (prefix: string) => `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}@test.com`;

describe("Application signup links", () => {
  let wasEnabled: boolean;
  let ownerId: string;

  before(async () => {
    process.env.NEXT_PUBLIC_APP_URL = "http://localhost:3000";
    captureEmailsForTests();
    wasEnabled = await isSignupEnabled();
    await setSignupEnabled(true);
    const owner = await prisma.user.create({
      data: { email: uniqueEmail("signup-owner"), passwordHash: "x", name: "Owner" },
    });
    ownerId = owner.id;
  });

  after(async () => {
    await setSignupEnabled(wasEnabled);
  });

  const makeApp = async (status: "ACTIVE" | "REVOKED" = "ACTIVE") =>
    prisma.application.create({ data: { ownerId, name: "Gig App", status } });

  it("resolves a live application's default plan", async () => {
    const app = await makeApp();
    await prisma.appPlan.create({ data: { applicationId: app.id, name: "Free", isDefault: true } });
    const result = await resolveApplicationSignup(app.uuid);
    assert.strictEqual(result.ok, true);
    if (result.ok) assert.strictEqual(result.plan.name, "Free");
  });

  it("gives the same generic error for unknown, revoked, and planless applications", async () => {
    const revoked = await makeApp("REVOKED");
    await prisma.appPlan.create({ data: { applicationId: revoked.id, name: "Free", isDefault: true } });
    const planless = await makeApp();
    for (const uuid of ["not-a-uuid", "00000000-0000-4000-8000-000000000000", revoked.uuid, planless.uuid]) {
      const r = await resolveApplicationSignup(uuid);
      assert.deepStrictEqual(r, { ok: false, message: APP_SIGNUP_UNAVAILABLE });
    }
  });

  it("does not offer an archived default plan", async () => {
    const app = await makeApp();
    await prisma.appPlan.create({ data: { applicationId: app.id, name: "Old", isDefault: false, status: "REVOKED" } });
    assert.strictEqual((await resolveApplicationSignup(app.uuid)).ok, false);
  });

  it("subscribes a new account to a free default plan as ACTIVE", async () => {
    const app = await makeApp();
    const plan = await prisma.appPlan.create({ data: { applicationId: app.id, name: "Free", isDefault: true } });
    const email = uniqueEmail("free-signup");
    const res = await signupRoute(json({ name: "Free User", email, password: PASSWORD, applicationUuid: app.uuid }));
    assert.strictEqual(res.status, 200);

    const user = await prisma.user.findUnique({ where: { email } });
    assert.ok(user);
    const sub = await prisma.appSubscription.findUnique({ where: { userId_applicationId: { userId: user.id, applicationId: app.id } } });
    assert.strictEqual(sub?.planId, plan.id);
    assert.strictEqual(sub?.status, "ACTIVE");
  });

  it("leaves a paid default plan PENDING_PAYMENT until billing confirms it", async () => {
    const app = await makeApp();
    await prisma.appPlan.create({ data: { applicationId: app.id, name: "Pro", monthlyPriceCents: 1000, isDefault: true } });
    const email = uniqueEmail("paid-signup");
    await signupRoute(json({ name: "Paid User", email, password: PASSWORD, applicationUuid: app.uuid }));
    const user = await prisma.user.findUnique({ where: { email } });
    const sub = await prisma.appSubscription.findUnique({ where: { userId_applicationId: { userId: user!.id, applicationId: app.id } } });
    assert.strictEqual(sub?.status, "PENDING_PAYMENT");
  });

  it("refuses an unavailable application link at signup without creating an account", async () => {
    const email = uniqueEmail("bad-link");
    const res = await signupRoute(json({ name: "X", email, password: PASSWORD, applicationUuid: "00000000-0000-4000-8000-000000000000" }));
    assert.strictEqual(res.status, 400);
    assert.strictEqual(await prisma.user.findUnique({ where: { email } }), null);
  });

  it("does not subscribe an existing account from a link", async () => {
    const app = await makeApp();
    await prisma.appPlan.create({ data: { applicationId: app.id, name: "Free", isDefault: true } });
    const existing = await prisma.user.create({ data: { email: uniqueEmail("existing"), passwordHash: "x" } });
    await signupRoute(json({ name: "X", email: existing.email, password: PASSWORD, applicationUuid: app.uuid }));
    const sub = await prisma.appSubscription.findUnique({ where: { userId_applicationId: { userId: existing.id, applicationId: app.id } } });
    assert.strictEqual(sub, null);
  });

  it("creates no user when the subscription step fails in the same transaction", async () => {
    const email = uniqueEmail("atomic");
    await assert.rejects(
      () =>
        dataStore.createUser({
          email,
          name: "Atomic",
          passwordHash: "x",
          inTransaction: async () => {
            throw new Error("subscription failed");
          },
        }),
      /subscription failed/
    );
    assert.strictEqual(await prisma.user.findUnique({ where: { email } }), null, "no orphan user is left behind");
  });
});
