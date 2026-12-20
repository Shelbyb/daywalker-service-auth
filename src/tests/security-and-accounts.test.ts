import { describe, it, before } from "node:test";
import assert from "node:assert";
import Stripe from "stripe";
import { prisma } from "@/lib/prisma";
import { dataStore } from "@/lib/data-store";
import { hashPassword, signToken } from "@/lib/auth";
import { encryptData } from "@/lib/encryption";
import { base32Encode, generateTotp, verifyTotp, currentStep } from "@/lib/totp";
import { captureEmailsForTests, type EmailMessage } from "@/lib/email/mailer";
import { POST as loginRoute } from "@/app/api/v1/auth/login/route";
import { POST as mfaLoginRoute } from "@/app/api/v1/auth/login/mfa/route";
import { GET as meRoute } from "@/app/api/v1/auth/me/route";
import { POST as forgotRoute } from "@/app/api/v1/auth/password/forgot/route";
import { POST as resetRoute } from "@/app/api/v1/auth/password/reset/route";
import { POST as createUserRoute } from "@/app/api/v1/admin/users/route";
import { setSecretsProvider, SECRET_NAMES } from "@/lib/secrets";
import { MemorySecrets } from "@/lib/secrets/memory";
import { POST as stripeWebhookRoute } from "@/app/api/v1/webhooks/stripe/route";
import { createTestSession } from "./helpers";

const PASSWORD = "Correct-Horse-Battery-9";

function json(url: string, body: unknown, headers: Record<string, string> = {}) {
  return new Request(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

async function createUserWithPassword(prefix: string) {
  return prisma.user.create({
    data: {
      email: `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}@test.com`,
      passwordHash: await hashPassword(PASSWORD),
      emailVerifiedAt: new Date(),
    },
  });
}

describe("Security: TOTP, sessions, MFA login", () => {
  it("matches the RFC 6238 SHA-1 test vector", () => {
    const secret = base32Encode(Buffer.from("12345678901234567890"));
    // RFC 6238 Appendix B: T=59s -> 94287082 (8 digits); 6-digit truncation is 287082
    assert.strictEqual(generateTotp(secret, Math.floor(59 / 30)), "287082");
  });

  it("rejects TOTP reuse via lastUsedStep", () => {
    const secret = base32Encode(Buffer.from("abcdefghijabcdefghij"));
    const step = currentStep();
    const code = generateTotp(secret, step);
    assert.strictEqual(verifyTotp(secret, code), step);
    assert.strictEqual(verifyTotp(secret, code, step), null);
    assert.strictEqual(verifyTotp(secret, "000000x"), null);
  });

  it("revokes sessions when sessionVersion is bumped", async () => {
    const { user, token } = await createTestSession("USER");
    const req = () => new Request("http://localhost/api/v1/auth/me", { headers: { Authorization: `Bearer ${token}` } });

    assert.strictEqual((await meRoute(req())).status, 200);
    await prisma.user.update({ where: { id: user.id }, data: { sessionVersion: { increment: 1 } } });
    assert.strictEqual((await meRoute(req())).status, 401);
  });

  it("uses the database role, not the JWT claim", async () => {
    const { user } = await createTestSession("USER");
    // A token claiming ADMIN for a USER account must not grant admin access
    const forged = await signToken({ id: user.id, email: user.email, role: "ADMIN" });
    const res = await createUserRoute(
      json("http://localhost/api/v1/admin/users", { email: "x@test.com", password: PASSWORD }, {
        Authorization: `Bearer ${forged}`,
      })
    );
    assert.strictEqual(res.status, 403);
  });

  it("requires a valid, non-replayed TOTP code when MFA is enabled", async () => {
    const user = await createUserWithPassword("mfa");
    const secret = base32Encode(Buffer.from("mfa-secret-for-tests"));
    await prisma.user.update({
      where: { id: user.id },
      data: { mfaEnabled: true, mfaSecret: encryptData(secret) },
    });

    const loginRes = await loginRoute(json("http://localhost/api/v1/auth/login", { email: user.email, password: PASSWORD }));
    const loginBody = await loginRes.json();
    assert.strictEqual(loginRes.status, 200);
    assert.strictEqual(loginBody.mfaRequired, true);
    assert.strictEqual(loginBody.token, undefined, "no session before second factor");

    // The MFA challenge token is not a session token
    const meWithChallenge = await meRoute(
      new Request("http://localhost/api/v1/auth/me", { headers: { Authorization: `Bearer ${loginBody.mfaToken}` } })
    );
    assert.strictEqual(meWithChallenge.status, 401);

    const bad = await mfaLoginRoute(json("http://localhost/x", { mfaToken: loginBody.mfaToken, code: "000000" }));
    assert.strictEqual(bad.status, 401);

    const code = generateTotp(secret);
    const good = await mfaLoginRoute(json("http://localhost/x", { mfaToken: loginBody.mfaToken, code }));
    assert.strictEqual(good.status, 200);
    assert.ok(good.headers.get("set-cookie")?.includes("auth_session_token="));

    const replay = await mfaLoginRoute(json("http://localhost/x", { mfaToken: loginBody.mfaToken, code }));
    assert.strictEqual(replay.status, 401, "same code cannot be used twice");
  });

  it("records failed logins in the audit log", async () => {
    const email = `nobody_${Date.now()}@test.com`;
    await loginRoute(json("http://localhost/api/v1/auth/login", { email, password: "wrong-password" }));
    const entry = await prisma.auditLog.findFirst({ where: { action: "auth.login.failed", actorEmail: email } });
    assert.ok(entry, "failed login should be audited");
  });
});

describe("Accounts: password reset & invites", () => {
  let outbox: EmailMessage[];
  before(() => {
    process.env.NEXT_PUBLIC_APP_URL = "http://localhost:3000";
    outbox = captureEmailsForTests();
  });

  const tokenFrom = (msg: EmailMessage) => {
    const match = msg.text.match(/token=([A-Za-z0-9_-]+)/);
    assert.ok(match, "email should contain a token link");
    return match[1];
  };

  it("resets a password via an emailed single-use link and revokes old sessions", async () => {
    const user = await createUserWithPassword("reset");
    const oldSession = await signToken({ id: user.id, email: user.email, role: "USER", sessionVersion: 0 });

    const forgot = await forgotRoute(json("http://localhost/x", { email: user.email }));
    assert.strictEqual(forgot.status, 200);
    const email = outbox.find((m) => m.to === user.email);
    assert.ok(email, "reset email sent");
    const token = tokenFrom(email);

    // Unknown emails get the same response and no email
    const before = outbox.length;
    const unknown = await forgotRoute(json("http://localhost/x", { email: `ghost_${Date.now()}@test.com` }));
    assert.strictEqual(unknown.status, 200);
    assert.strictEqual(outbox.length, before);

    const weak = await resetRoute(json("http://localhost/x", { token, newPassword: "short" }));
    assert.strictEqual(weak.status, 400);

    const NEW_PASSWORD = "Brand-New-Passphrase-42";
    const ok = await resetRoute(json("http://localhost/x", { token, newPassword: NEW_PASSWORD }));
    assert.strictEqual(ok.status, 200);

    const reuse = await resetRoute(json("http://localhost/x", { token, newPassword: "Another-Passphrase-43" }));
    assert.strictEqual(reuse.status, 400, "token is single-use");

    const me = await meRoute(
      new Request("http://localhost/api/v1/auth/me", { headers: { Authorization: `Bearer ${oldSession}` } })
    );
    assert.strictEqual(me.status, 401, "old sessions revoked");

    const login = await loginRoute(json("http://localhost/api/v1/auth/login", { email: user.email, password: NEW_PASSWORD }));
    assert.strictEqual(login.status, 200);
  });

  it("emails an invite when an admin creates a user without a password", async () => {
    const { token } = await createTestSession("ADMIN");
    const email = `invitee_${Date.now()}@test.com`;
    const res = await createUserRoute(
      json("http://localhost/api/v1/admin/users", { email, name: "Invitee" }, { Authorization: `Bearer ${token}` })
    );
    const body = await res.json();
    assert.strictEqual(res.status, 201);
    assert.strictEqual(body.inviteSent, true);
    const invite = outbox.find((m) => m.to === email);
    assert.ok(invite && /invite=1/.test(invite.text), "invite email with invite link");
  });

  it("rejects weak initial passwords set by admins", async () => {
    const { token } = await createTestSession("ADMIN");
    const res = await createUserRoute(
      json(
        "http://localhost/api/v1/admin/users",
        { email: `weak_${Date.now()}@test.com`, password: "password", sendInvite: false },
        { Authorization: `Bearer ${token}` }
      )
    );
    assert.strictEqual(res.status, 400);
  });
});

describe("Billing: Stripe webhook", () => {
  const WEBHOOK_SECRET = "whsec_test_secret_for_unit_tests";
  const stripe = new Stripe("sk_test_unused");

  before(async () => {
    setSecretsProvider(new MemorySecrets({ [SECRET_NAMES.stripePlatformWebhookSecret]: WEBHOOK_SECRET }));
  });

  function signedRequest(event: object, secret = WEBHOOK_SECRET) {
    const payload = JSON.stringify(event);
    const signature = stripe.webhooks.generateTestHeaderString({ payload, secret });
    return new Request("http://localhost/api/v1/webhooks/stripe", {
      method: "POST",
      headers: { "Content-Type": "application/json", "stripe-signature": signature },
      body: payload,
    });
  }

  it("rejects bad signatures and applies paid checkouts exactly once", async () => {
    const user = await createUserWithPassword("buyer");
    const tier = await dataStore.createTier({
      name: "Webhook Pro",
      slug: `webhook-pro-${Date.now()}`,
      price: 49,
      billingFrequency: "MONTHLY",
    });

    const event = {
      id: `evt_test_${Date.now()}`,
      object: "event",
      type: "checkout.session.completed",
      data: {
        object: {
          id: "cs_test_123",
          object: "checkout.session",
          payment_status: "paid",
          client_reference_id: user.id,
          customer: `cus_test_${Date.now()}`,
          subscription: `sub_test_${Date.now()}`,
          amount_total: 4900,
          currency: "usd",
          metadata: { userId: user.id, itemType: "TIER", itemId: tier.id },
        },
      },
    };

    const forged = await stripeWebhookRoute(signedRequest(event, "whsec_wrong"));
    assert.strictEqual(forged.status, 400);
    assert.strictEqual((await prisma.user.findUnique({ where: { id: user.id } }))?.tierId, null);

    const ok = await stripeWebhookRoute(signedRequest(event));
    assert.strictEqual(ok.status, 200);
    const updated = await prisma.user.findUnique({ where: { id: user.id } });
    assert.strictEqual(updated?.tierId, tier.id);
    assert.ok(updated?.stripeSubscriptionId);

    const dup = await stripeWebhookRoute(signedRequest(event));
    assert.strictEqual((await dup.json()).duplicate, true);

    // Subscription cancellation downgrades to the default tier
    const cancel = await stripeWebhookRoute(
      signedRequest({
        id: `evt_test_cancel_${Date.now()}`,
        object: "event",
        type: "customer.subscription.deleted",
        data: { object: { id: updated!.stripeSubscriptionId, object: "subscription", status: "canceled" } },
      })
    );
    assert.strictEqual(cancel.status, 200);
    const downgraded = await prisma.user.findUnique({ where: { id: user.id } });
    assert.notStrictEqual(downgraded?.tierId, tier.id);
    assert.strictEqual(downgraded?.stripeSubscriptionId, null);
  });
});
