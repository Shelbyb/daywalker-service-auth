import { describe, it, before, after } from "node:test";
import assert from "node:assert";
import crypto from "node:crypto";

/** The unkeyed digest that rows written before the pepper hold. Used here only to prove those rows are refused. */
const unkeyedDigest = (raw: string) => crypto.createHash("sha256").update(raw).digest("hex");
import { prisma } from "@/lib/prisma";
import { dataStore } from "@/lib/data-store";
import { hashToken } from "@/lib/token";
import { createAccountToken, findValidAccountToken } from "@/lib/account-tokens";
import { AccountTokenType } from "@prisma/client";
import { createTestSession } from "./helpers";

describe("token hashing: pepper only", () => {
  let userId = "";
  let serviceId = "";
  const keyPrefix = "srv_live_legacy";

  before(async () => {
    const session = await createTestSession("USER");
    userId = session.user.id;
    const service = await dataStore.createService({
      name: "Pepper upgrade service",
      slug: `pepper-svc-${Date.now()}`,
      rateLimitPerMinute: 60,
      rateLimitPerHour: 1000,
    });
    serviceId = service.id;
  });

  after(async () => {
    await prisma.apiToken.deleteMany({ where: { keyPrefix } });
  });

  it("a new API token is stored only under the pepper hash", async () => {
    const raw = `srv_live_${crypto.randomBytes(32).toString("hex")}`;
    const created = await dataStore.createToken({ name: "new", keyPrefix: "srv_live_new", tokenHash: await hashToken(raw), userId, serviceId });
    const row = await prisma.apiToken.findUnique({ where: { id: created.id } });
    assert.equal(row!.tokenHash, await hashToken(raw));
    assert.notEqual(row!.tokenHash, unkeyedDigest(raw));
    assert.equal((await dataStore.findApiTokenByRawKey(raw))?.id, created.id);
  });

  it("a row holding the old unkeyed digest is refused and left as it is", async () => {
    const raw = `srv_live_${crypto.randomBytes(32).toString("hex")}`;
    const created = await dataStore.createToken({ name: "legacy", keyPrefix, tokenHash: unkeyedDigest(raw), userId, serviceId });

    assert.equal(await dataStore.findApiTokenByRawKey(raw), null, "unkeyed digest no longer authenticates");
    const after = await prisma.apiToken.findUnique({ where: { id: created.id } });
    assert.equal(after!.tokenHash, unkeyedDigest(raw), "row is not rewritten");
  });

  it("an unknown token matches nothing", async () => {
    assert.equal(await dataStore.findApiTokenByRawKey(`srv_live_${"0".repeat(64)}`), null);
  });

  it("account tokens: a row holding the old unkeyed digest is refused", async () => {
    const raw = crypto.randomBytes(32).toString("base64url");
    const row = await prisma.accountToken.create({
      data: { userId, type: AccountTokenType.EMAIL_VERIFICATION, tokenHash: unkeyedDigest(raw), expiresAt: new Date(Date.now() + 60_000) },
    });
    assert.equal(await findValidAccountToken(raw), null);
    await prisma.accountToken.delete({ where: { id: row.id } });
  });

  it("a freshly issued account token is stored under the pepper hash", async () => {
    const raw = await createAccountToken(userId, AccountTokenType.EMAIL_VERIFICATION);
    const row = await prisma.accountToken.findFirst({ where: { userId, usedAt: null }, orderBy: { createdAt: "desc" } });
    assert.equal(row!.tokenHash, await hashToken(raw));
  });
});
