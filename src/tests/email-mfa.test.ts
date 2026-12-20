import { describe, it } from "node:test";
import assert from "node:assert";
import crypto from "node:crypto";
import prisma from "@/lib/prisma";
import { hashCode, verifyEmailMfaCode, EMAIL_MFA_MAX_ATTEMPTS } from "@/lib/email-mfa";

const RUN = crypto.randomBytes(3).toString("hex");

async function userWithCode(code: string, expiresInMs = 10 * 60 * 1000, label = "a") {
  const user = await prisma.user.create({ data: { email: `emfa_${label}_${RUN}@test.com`, passwordHash: "x", emailMfaEnabled: true } });
  await prisma.emailMfaCode.create({
    data: { userId: user.id, codeHash: hashCode(user.id, code), expiresAt: new Date(Date.now() + expiresInMs) },
  });
  return user;
}

describe("email MFA codes", () => {

  it("accepts the right code once, then refuses a replay", async () => {
    const user = await userWithCode("123456", undefined, "once");
    assert.strictEqual(await verifyEmailMfaCode(user.id, "123456"), true);
    assert.strictEqual(await verifyEmailMfaCode(user.id, "123456"), false);
  });

  it("refuses a wrong code and counts the attempt", async () => {
    const user = await userWithCode("654321", undefined, "wrong");
    assert.strictEqual(await verifyEmailMfaCode(user.id, "000000"), false);
    const row = await prisma.emailMfaCode.findFirstOrThrow({ where: { userId: user.id } });
    assert.strictEqual(row.attempts, 1);
    assert.strictEqual(row.usedAt, null);
  });

  it("locks the code after too many wrong guesses, even for the right one", async () => {
    const user = await userWithCode("222222", undefined, "lock");
    for (let i = 0; i < EMAIL_MFA_MAX_ATTEMPTS; i++) {
      assert.strictEqual(await verifyEmailMfaCode(user.id, "999999"), false);
    }
    assert.strictEqual(await verifyEmailMfaCode(user.id, "222222"), false);
  });

  it("refuses an expired code", async () => {
    const user = await userWithCode("333333", -1000, "expired");
    assert.strictEqual(await verifyEmailMfaCode(user.id, "333333"), false);
  });

  it("refuses anything that isn't six digits", async () => {
    const user = await userWithCode("444444", undefined, "format");
    assert.strictEqual(await verifyEmailMfaCode(user.id, "4444"), false);
    assert.strictEqual(await verifyEmailMfaCode(user.id, "abcdef"), false);
  });
});
