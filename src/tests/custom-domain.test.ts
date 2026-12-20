import { describe, it, before, after } from "node:test";
import assert from "node:assert";
import { prisma } from "@/lib/prisma";
import { hashPassword, signToken } from "@/lib/auth";
import { setTxtResolverForTests, txtRecordsContainToken, verificationRecordName } from "@/lib/hosted-domains";
import { PUT as setDomain, DELETE as removeDomain } from "@/app/api/v1/applications/[id]/hosted/domain/route";
import { POST as verifyDomain } from "@/app/api/v1/applications/[id]/hosted/domain/verify/route";

const PASSWORD = "Correct-Horse-Battery-9";

function req(url: string, method: string, body: unknown, token?: string) {
  return new Request(url, {
    method,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function makeUser(prefix: string, tierId: string | null = null) {
  const user = await prisma.user.create({
    data: {
      email: `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}@test.com`,
      passwordHash: await hashPassword(PASSWORD),
      emailVerifiedAt: new Date(),
      tierId,
    },
  });
  const token = await signToken({ id: user.id, email: user.email, role: "USER", sessionVersion: user.sessionVersion });
  return { user, token };
}

describe("custom domain TXT check", () => {
  it("matches a token split across TXT chunks, and nothing else", () => {
    assert.ok(txtRecordsContainToken([["abc", "def"]], "abcdef"));
    assert.ok(!txtRecordsContainToken([["abcdef"]], "abcdeg"));
    assert.ok(!txtRecordsContainToken([], "abcdef"));
    assert.strictEqual(verificationRecordName("shop.example.com"), "_daywalker-verify.shop.example.com");
  });
});

describe("custom domain routes", () => {
  let tierId: string;
  before(async () => {
    const tier = await prisma.tier.create({
      data: { name: "Premium", slug: `premium-${Date.now()}`, customDomains: true },
    });
    tierId = tier.id;
  });
  after(() => setTxtResolverForTests(null));

  it("requires the premium tier, then sets, verifies, and removes a domain", async () => {
    const { user, token } = await makeUser("owner");
    const app = await prisma.application.create({ data: { ownerId: user.id, name: "Shop" } });
    const url = `http://localhost/x/${app.id}`;
    const domain = `shop-${Date.now()}.example.com`;

    const denied = await setDomain(req(url, "PUT", { domain }, token), { params: Promise.resolve({ id: app.id }) });
    assert.strictEqual(denied.status, 402, "a free plan can't use a custom domain");

    await prisma.user.update({ where: { id: user.id }, data: { tierId } });

    const set = await setDomain(req(url, "PUT", { domain }, token), { params: Promise.resolve({ id: app.id }) });
    assert.strictEqual(set.status, 200);
    const body = await set.json();
    assert.strictEqual(body.customDomainStatus, "PENDING");
    assert.strictEqual(body.verification.name, verificationRecordName(domain));
    const expected = body.verification.value as string;

    setTxtResolverForTests(async () => [["not-the-token"]]);
    const early = await verifyDomain(req(url, "POST", undefined, token), { params: Promise.resolve({ id: app.id }) });
    assert.strictEqual(early.status, 422);

    setTxtResolverForTests(async (name) => {
      assert.strictEqual(name, verificationRecordName(domain));
      return [[expected]];
    });
    const ok = await verifyDomain(req(url, "POST", undefined, token), { params: Promise.resolve({ id: app.id }) });
    assert.strictEqual(ok.status, 200);
    assert.strictEqual((await ok.json()).customDomainStatus, "VERIFIED");

    const removed = await removeDomain(req(url, "DELETE", undefined, token), { params: Promise.resolve({ id: app.id }) });
    assert.strictEqual(removed.status, 200);
    const after = await prisma.application.findUnique({ where: { id: app.id }, select: { customDomain: true } });
    assert.strictEqual(after?.customDomain, null);
  });

  it("refuses reserved and platform names, and other owners", async () => {
    const { user, token } = await makeUser("owner2", tierId);
    const { token: otherToken } = await makeUser("stranger", tierId);
    const app = await prisma.application.create({ data: { ownerId: user.id, name: "Other" } });
    const url = `http://localhost/x/${app.id}`;
    const params = { params: Promise.resolve({ id: app.id }) };

    const platform = await setDomain(req(url, "PUT", { domain: "auth.daywalker.dev" }, token), params);
    assert.strictEqual(platform.status, 400);
    const hosted = await setDomain(req(url, "PUT", { domain: "acme.daywalker.host" }, token), params);
    assert.strictEqual(hosted.status, 400);

    const stranger = await setDomain(req(url, "PUT", { domain: `x-${Date.now()}.example.com` }, otherToken), params);
    assert.strictEqual(stranger.status, 403);
  });

  it("won't let two applications claim the same domain", async () => {
    const { user, token } = await makeUser("owner3", tierId);
    const domain = `dup-${Date.now()}.example.com`;
    const first = await prisma.application.create({ data: { ownerId: user.id, name: "First", customDomain: domain, customDomainStatus: "PENDING" } });
    const second = await prisma.application.create({ data: { ownerId: user.id, name: "Second" } });
    const res = await setDomain(
      req(`http://localhost/x/${second.id}`, "PUT", { domain }, token),
      { params: Promise.resolve({ id: second.id }) }
    );
    assert.strictEqual(res.status, 409);
    assert.ok(first.id);
  });
});
