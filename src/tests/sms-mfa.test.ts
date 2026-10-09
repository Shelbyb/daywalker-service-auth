import { describe, it, before } from "node:test";
import assert from "node:assert";
import { prisma } from "@/lib/prisma";
import { hashPassword, signToken } from "@/lib/auth";
import { generateTotp } from "@/lib/totp";
import { mockTwilioForTests, normalizePhone, maskPhone, type TwilioTestMock } from "@/lib/twilio";
import { POST as smsMfaRoute } from "@/app/api/v1/auth/mfa/sms/route";
import { POST as totpMfaRoute, GET as mfaStatusRoute } from "@/app/api/v1/auth/mfa/route";
import { POST as loginRoute } from "@/app/api/v1/auth/login/route";
import { POST as loginMfaRoute } from "@/app/api/v1/auth/login/mfa/route";
import { POST as loginMfaSmsRoute } from "@/app/api/v1/auth/login/mfa/sms/route";

const PASSWORD = "Correct-Horse-Battery-9";
const PHONE = "+15550109999";

function json(url: string, body: unknown, token?: string) {
  return new Request(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
}

async function createVerifiedUser(prefix: string) {
  const user = await prisma.user.create({
    data: {
      email: `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}@test.com`,
      passwordHash: await hashPassword(PASSWORD),
      emailVerifiedAt: new Date(),
    },
  });
  const token = await signToken({ id: user.id, email: user.email, role: "USER", sessionVersion: user.sessionVersion });
  return { user, token };
}

/** Enroll SMS for a fresh user; returns the post-enable session and recovery codes. */
async function enrollSms(prefix: string) {
  const { user, token } = await createVerifiedUser(prefix);
  const start = await smsMfaRoute(json("http://localhost/x", { action: "start", phoneNumber: "+1 (555) 010-9999" }, token));
  assert.strictEqual(start.status, 200);
  const enable = await smsMfaRoute(json("http://localhost/x", { action: "enable", code: "123456" }, token));
  assert.strictEqual(enable.status, 200);
  const body = await enable.json();
  return { user, token: body.token as string, recoveryCodes: body.recoveryCodes as string[] | undefined };
}

async function beginLogin(email: string) {
  const res = await loginRoute(json("http://localhost/x", { email, password: PASSWORD }));
  assert.strictEqual(res.status, 200);
  return res.json();
}

describe("Twilio helpers", () => {
  it("normalizes and masks phone numbers", () => {
    assert.strictEqual(normalizePhone("+1 (555) 010-9999"), PHONE);
    assert.strictEqual(normalizePhone("555-010-9999"), null, "a country code is required");
    assert.strictEqual(normalizePhone("+0123"), null);
    assert.strictEqual(maskPhone(PHONE), "+1••••••9999");
  });
});

describe("SMS two-factor (Twilio Verify)", () => {
  let twilio: TwilioTestMock;
  before(() => {
    twilio = mockTwilioForTests();
  });

  it("enrolls a phone only after the texted code is confirmed", async () => {
    twilio.configured = true;
    const { user, token } = await createVerifiedUser("sms-enroll");

    const bad = await smsMfaRoute(json("http://localhost/x", { action: "start", phoneNumber: "5550109999" }, token));
    assert.strictEqual(bad.status, 400);

    const start = await smsMfaRoute(json("http://localhost/x", { action: "start", phoneNumber: PHONE }, token));
    assert.strictEqual(start.status, 200);
    assert.ok(twilio.sent.includes(PHONE));

    const wrong = await smsMfaRoute(json("http://localhost/x", { action: "enable", code: "000000" }, token));
    assert.strictEqual(wrong.status, 400);
    assert.strictEqual((await prisma.user.findUnique({ where: { id: user.id } }))?.smsMfaEnabled, false);

    const enable = await smsMfaRoute(json("http://localhost/x", { action: "enable", code: "123456" }, token));
    assert.strictEqual(enable.status, 200);
    const body = await enable.json();
    assert.strictEqual(body.recoveryCodes.length, 10, "first method issues recovery codes");

    const saved = await prisma.user.findUnique({ where: { id: user.id } });
    assert.strictEqual(saved?.smsMfaEnabled, true);
    assert.ok(saved?.phoneVerifiedAt);
  });

  it("requires a texted code (or recovery code) at login", async () => {
    twilio.configured = true;
    const { user, recoveryCodes } = await enrollSms("sms-login");

    const challenge = await beginLogin(user.email);
    assert.strictEqual(challenge.mfaRequired, true);
    assert.deepStrictEqual(challenge.mfaMethods, ["sms"]);
    assert.strictEqual(challenge.maskedPhone, "+1••••••9999");
    assert.strictEqual(challenge.token, undefined, "no session before the second factor");

    const send = await loginMfaSmsRoute(json("http://localhost/x", { mfaToken: challenge.mfaToken }));
    assert.strictEqual(send.status, 200);

    const wrong = await loginMfaRoute(json("http://localhost/x", { mfaToken: challenge.mfaToken, code: "000000", method: "sms" }));
    assert.strictEqual(wrong.status, 401);
    const ok = await loginMfaRoute(json("http://localhost/x", { mfaToken: challenge.mfaToken, code: "123456", method: "sms" }));
    assert.strictEqual(ok.status, 200);

    const again = await beginLogin(user.email);
    const recovery = await loginMfaRoute(
      json("http://localhost/x", { mfaToken: again.mfaToken, code: recoveryCodes![0], method: "sms" })
    );
    assert.strictEqual(recovery.status, 200);
    assert.strictEqual((await recovery.json()).recoveryCodesRemaining, 9);
  });

  it("shares recovery codes with TOTP and keeps them while either method is on", async () => {
    twilio.configured = true;
    let { user, token } = await enrollSms("sms-both");

    // Add the authenticator app: no second set of recovery codes
    const setup = await totpMfaRoute(json("http://localhost/x", { action: "setup" }, token));
    const { secret } = await setup.json();
    const enableTotp = await totpMfaRoute(json("http://localhost/x", { action: "enable", code: generateTotp(secret) }, token));
    assert.strictEqual(enableTotp.status, 200);
    const totpBody = await enableTotp.json();
    assert.strictEqual(totpBody.recoveryCodes, undefined);
    token = totpBody.token;

    const status = await (await mfaStatusRoute(new Request("http://localhost/x", { headers: { Authorization: `Bearer ${token}` } }))).json();
    assert.strictEqual(status.mfaEnabled, true);
    assert.strictEqual(status.smsMfaEnabled, true);
    assert.strictEqual(status.recoveryCodesRemaining, 10);
    assert.deepStrictEqual((await beginLogin(user.email)).mfaMethods, ["totp", "sms"]);

    // Turning SMS off leaves TOTP and the recovery codes in place
    await smsMfaRoute(json("http://localhost/x", { action: "send" }, token));
    const disable = await smsMfaRoute(json("http://localhost/x", { action: "disable", password: PASSWORD, code: "123456" }, token));
    assert.strictEqual(disable.status, 200);

    const saved = await prisma.user.findUnique({ where: { id: user.id } });
    assert.strictEqual(saved?.smsMfaEnabled, false);
    assert.strictEqual(saved?.phoneNumber, null);
    assert.strictEqual(saved?.mfaEnabled, true);
    assert.strictEqual(saved?.mfaRecoveryCodes.length, 10);
    assert.deepStrictEqual((await beginLogin(user.email)).mfaMethods, ["totp"]);
  });

  it("clears recovery codes when the last method is disabled", async () => {
    twilio.configured = true;
    const { user, token, recoveryCodes } = await enrollSms("sms-off");
    const disable = await smsMfaRoute(
      json("http://localhost/x", { action: "disable", password: PASSWORD, code: recoveryCodes![0] }, token)
    );
    assert.strictEqual(disable.status, 200);
    const saved = await prisma.user.findUnique({ where: { id: user.id } });
    assert.strictEqual(saved?.mfaRecoveryCodes.length, 0);

    const login = await loginRoute(json("http://localhost/x", { email: user.email, password: PASSWORD }));
    assert.strictEqual((await login.json()).mfaRequired, undefined);
  });

  it("refuses enrollment when Twilio isn't configured", async () => {
    twilio.configured = false;
    const { token } = await createVerifiedUser("sms-off-provider");
    const res = await smsMfaRoute(json("http://localhost/x", { action: "start", phoneNumber: PHONE }, token));
    assert.strictEqual(res.status, 503);
    twilio.configured = true;
  });
});
