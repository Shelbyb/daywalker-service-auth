import { describe, it, before, after } from "node:test";
import assert from "node:assert";
import { prisma } from "@/lib/prisma";
import { dataStore } from "@/lib/data-store";
import { SIGNUP_SERVICE_UNAVAILABLE } from "@/lib/signup";
import { captureEmailsForTests, type EmailMessage } from "@/lib/email/mailer";
import { isSignupEnabled, setSignupEnabled } from "@/lib/signup";
import { POST as signupRoute, GET as signupStatusRoute } from "@/app/api/v1/auth/signup/route";
import { POST as verifyRoute } from "@/app/api/v1/auth/verify-email/route";
import { POST as resendRoute } from "@/app/api/v1/auth/verify-email/resend/route";
import { POST as loginRoute } from "@/app/api/v1/auth/login/route";
import { POST as resetRoute } from "@/app/api/v1/auth/password/reset/route";

const PASSWORD = "Correct-Horse-Battery-9";
let ipCounter = 0;

// Unique client IP per request so per-IP rate limits (persisted in Valkey) don't leak between runs
function json(url: string, body: unknown) {
  return new Request(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-real-ip": `10.${(Date.now() >> 16) & 255}.${(Date.now() >> 8) & 255}.${ipCounter++ % 255}`,
    },
    body: JSON.stringify(body),
  });
}

const uniqueEmail = (prefix: string) =>
  `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}@test.com`;

function tokenFrom(msg: EmailMessage | undefined) {
  assert.ok(msg, "an email should have been sent");
  const match = msg.text.match(/token=([A-Za-z0-9_-]+)/);
  assert.ok(match, "email should contain a token link");
  return match[1];
}

describe("Public signup & email verification", () => {
  let outbox: EmailMessage[];
  let wasEnabled: boolean;

  before(async () => {
    process.env.NEXT_PUBLIC_APP_URL = "http://localhost:3000";
    outbox = captureEmailsForTests();
    wasEnabled = await isSignupEnabled();
  });

  after(async () => {
    await setSignupEnabled(wasEnabled);
  });

  const lastEmailTo = (to: string) => [...outbox].reverse().find((m) => m.to === to);

  it("is refused while disabled", async () => {
    await setSignupEnabled(false);
    assert.strictEqual((await (await signupStatusRoute(new Request("http://localhost/x"))).json()).enabled, false);
    const res = await signupRoute(json("http://localhost/x", { name: "N", email: uniqueEmail("off"), password: PASSWORD }));
    assert.strictEqual(res.status, 403);
    await setSignupEnabled(true);
  });

  it("validates input", async () => {
    await setSignupEnabled(true);
    const weak = await signupRoute(json("http://localhost/x", { name: "N", email: uniqueEmail("weak"), password: "short" }));
    assert.strictEqual(weak.status, 400);
    const noName = await signupRoute(json("http://localhost/x", { name: " ", email: uniqueEmail("noname"), password: PASSWORD }));
    assert.strictEqual(noName.status, 400);
  });

  it("creates an unverified USER that can sign in only after verifying", async () => {
    await setSignupEnabled(true);
    const email = uniqueEmail("signup");
    const res = await signupRoute(json("http://localhost/x", { name: "New Person", email, password: PASSWORD }));
    assert.strictEqual(res.status, 200);

    const user = await prisma.user.findFirst({ where: { email } });
    assert.ok(user);
    assert.strictEqual(user.role, "USER");
    assert.strictEqual(user.name, "New Person");
    assert.strictEqual(user.emailVerifiedAt, null);
    const defaultTier = await prisma.tier.findFirst({ where: { isDefault: true, deletedAt: null } });
    assert.strictEqual(user.tierId, defaultTier?.id ?? null);

    const blocked = await loginRoute(json("http://localhost/x", { email, password: PASSWORD }));
    assert.strictEqual(blocked.status, 403);
    assert.strictEqual((await blocked.json()).code, "EMAIL_NOT_VERIFIED");

    const token = tokenFrom(lastEmailTo(email));
    const verified = await verifyRoute(json("http://localhost/x", { token }));
    assert.strictEqual(verified.status, 200);
    const reuse = await verifyRoute(json("http://localhost/x", { token }));
    assert.strictEqual(reuse.status, 400, "verification links are single-use");

    const ok = await loginRoute(json("http://localhost/x", { email, password: PASSWORD }));
    assert.strictEqual(ok.status, 200);
  });

  it("gives the same response for an existing verified email and sends nothing", async () => {
    await setSignupEnabled(true);
    const email = uniqueEmail("dupe");
    const first = await signupRoute(json("http://localhost/x", { name: "A", email, password: PASSWORD }));
    await verifyRoute(json("http://localhost/x", { token: tokenFrom(lastEmailTo(email)) }));

    const sentBefore = outbox.length;
    const again = await signupRoute(json("http://localhost/x", { name: "B", email, password: PASSWORD }));
    assert.strictEqual(again.status, 200);
    assert.deepStrictEqual(await again.json(), await first.json());
    assert.strictEqual(outbox.length, sentBefore);
  });

  it("doesn't let an earlier signup's password survive on an unverified account", async () => {
    await setSignupEnabled(true);
    const email = uniqueEmail("hijack");
    const ATTACKER_PASSWORD = "Attacker-Chosen-Pass-1";

    // Someone else registers the address first
    await signupRoute(json("http://localhost/x", { name: "Attacker", email, password: ATTACKER_PASSWORD }));
    const attackerVerifyToken = tokenFrom(lastEmailTo(email));

    // The real owner signs up later and gets a choose-your-password link, not a verification link
    await signupRoute(json("http://localhost/x", { name: "Owner", email, password: PASSWORD }));
    const ownerEmail = lastEmailTo(email);
    assert.match(ownerEmail!.subject, /finish creating/i);
    assert.match(ownerEmail!.text, /reset-password\?token=/);

    // The earlier verification link no longer activates the attacker's password
    assert.strictEqual((await verifyRoute(json("http://localhost/x", { token: attackerVerifyToken }))).status, 400);

    const OWNER_PASSWORD = "Owner-Chosen-Passphrase-7";
    const reset = await resetRoute(json("http://localhost/x", { token: tokenFrom(ownerEmail), newPassword: OWNER_PASSWORD }));
    assert.strictEqual(reset.status, 200);

    const user = await prisma.user.findFirst({ where: { email } });
    assert.ok(user?.emailVerifiedAt, "setting the password verifies the email");
    assert.strictEqual((await loginRoute(json("http://localhost/x", { email, password: ATTACKER_PASSWORD }))).status, 401);
    assert.strictEqual((await loginRoute(json("http://localhost/x", { email, password: OWNER_PASSWORD }))).status, 200);
  });

  it("re-sends verification only for unverified accounts, with a generic response", async () => {
    await setSignupEnabled(true);
    const email = uniqueEmail("resend");
    await signupRoute(json("http://localhost/x", { name: "R", email, password: PASSWORD }));

    const sentBefore = outbox.length;
    const resent = await resendRoute(json("http://localhost/x", { email }));
    assert.strictEqual(resent.status, 200);
    assert.strictEqual(outbox.length, sentBefore + 1);

    const unknown = await resendRoute(json("http://localhost/x", { email: uniqueEmail("ghost") }));
    assert.strictEqual(unknown.status, 200);
    assert.deepStrictEqual(await unknown.json(), await resent.json());
    assert.strictEqual(outbox.length, sentBefore + 1);
  });

  describe("service-specific signup links", () => {
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    let live: any;
    let draft: any;
    let inactive: any;
    let exclusive: any;

    before(async () => {
      live = await dataStore.createService({ name: "Signup Live", slug: `signup-live-${suffix}`, status: "ACTIVE" });
      draft = await dataStore.createService({ name: "Signup Draft", slug: `signup-draft-${suffix}`, status: "DRAFT" });
      inactive = await dataStore.createService({ name: "Signup Off", slug: `signup-off-${suffix}`, status: "INACTIVE" });
      // Not linked to the default tier, so a new account can't have it
      exclusive = await dataStore.createService({
        name: "Signup Exclusive",
        slug: `signup-excl-${suffix}`,
        status: "ACTIVE",
        isExclusiveTier: true,
      });
    });

    const lookup = async (slug: string) =>
      (await signupStatusRoute(new Request(`http://localhost/api/v1/auth/signup?service=${encodeURIComponent(slug)}`))).json();

    it("looks up a usable service by slug", async () => {
      await setSignupEnabled(true);
      const found = await lookup(live.slug.toUpperCase());
      assert.deepStrictEqual(found.service, { name: "Signup Live", slug: live.slug, description: null });
      assert.strictEqual(found.serviceError, undefined);
    });

    it("gives the same answer for missing, hidden, and deactivated services", async () => {
      await setSignupEnabled(true);
      for (const slug of [`nope-${suffix}`, draft.slug, inactive.slug, "../bad slug"]) {
        const res = await lookup(slug);
        assert.strictEqual(res.service, null, slug);
        assert.strictEqual(res.serviceError, SIGNUP_SERVICE_UNAVAILABLE, slug);
      }
      assert.match((await lookup(exclusive.slug)).serviceError, /upgraded plan/);
    });

    it("entitles the new account to the service", async () => {
      await setSignupEnabled(true);
      const email = uniqueEmail("svc");
      const res = await signupRoute(json("http://localhost/x", { name: "S", email, password: PASSWORD, serviceSlug: live.slug }));
      assert.strictEqual(res.status, 200);
      const user = await prisma.user.findFirst({ where: { email } });
      assert.ok(user);
      assert.strictEqual(await dataStore.hasEntitlement(user.id, live.id), true);
    });

    it("rejects services a new account can't have, without creating the account", async () => {
      await setSignupEnabled(true);
      for (const svc of [draft, inactive, exclusive]) {
        const email = uniqueEmail("svc-bad");
        const res = await signupRoute(json("http://localhost/x", { name: "S", email, password: PASSWORD, serviceSlug: svc.slug }));
        assert.strictEqual(res.status, 400, svc.slug);
        assert.strictEqual(await prisma.user.count({ where: { email } }), 0, svc.slug);
      }
    });

    it("doesn't grant the service to an existing account", async () => {
      await setSignupEnabled(true);
      const email = uniqueEmail("svc-existing");
      await signupRoute(json("http://localhost/x", { name: "E", email, password: PASSWORD }));
      const again = await signupRoute(json("http://localhost/x", { name: "E", email, password: PASSWORD, serviceSlug: live.slug }));
      assert.strictEqual(again.status, 200);
      const user = await prisma.user.findFirst({ where: { email } });
      assert.strictEqual(await dataStore.hasEntitlement(user!.id, live.id), false);
    });
  });
});
