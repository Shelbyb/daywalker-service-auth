import { describe, it, before, after } from "node:test";
import assert from "node:assert";
import crypto from "node:crypto";
import { prisma } from "@/lib/prisma";
import { dataStore } from "@/lib/data-store";
import { hashToken, legacyTokenHash } from "@/lib/token";
import { createAccountToken, findValidAccountToken } from "@/lib/account-tokens";
import { AccountTokenType } from "@prisma/client";
import { createTestSession } from "./helpers";

describe("token hashing: pepper and legacy rows", () => {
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
    assert.notEqual(row!.tokenHash, legacyTokenHash(raw));
    assert.equal((await dataStore.findApiTokenByRawKey(raw))?.id, created.id);
  });

  it("a legacy API token still authenticates and is rewritten to the pepper hash on use", async () => {
    const raw = `srv_live_${crypto.randomBytes(32).toString("hex")}`;
    const created = await dataStore.createToken({ name: "legacy", keyPrefix, tokenHash: legacyTokenHash(raw), userId, serviceId });

    const found = await dataStore.findApiTokenByRawKey(raw);
    assert.equal(found?.id, created.id, "legacy row matches");
    const after = await prisma.apiToken.findUnique({ where: { id: created.id } });
    assert.equal(after!.tokenHash, await hashToken(raw), "row upgraded");

    // The old hash no longer matches, and the new one does.
    assert.equal(await dataStore.findTokenByHash(legacyTokenHash(raw)), null);
    assert.equal((await dataStore.findApiTokenByRawKey(raw))?.id, created.id);
  });

  it("an unknown token matches nothing", async () => {
    assert.equal(await dataStore.findApiTokenByRawKey(`srv_live_${"0".repeat(64)}`), null);
  });

  it("account tokens: a legacy row works once, then is rewritten", async () => {
    const raw = crypto.randomBytes(32).toString("base64url");
    const row = await prisma.accountToken.create({
      data: { userId, type: AccountTokenType.EMAIL_VERIFICATION, tokenHash: legacyTokenHash(raw), expiresAt: new Date(Date.now() + 60_000) },
    });
    const found = await findValidAccountToken(raw);
    assert.equal(found?.id, row.id);
    const after = await prisma.accountToken.findUnique({ where: { id: row.id } });
    assert.equal(after!.tokenHash, await hashToken(raw));
    await prisma.accountToken.delete({ where: { id: row.id } });
  });

  it("a freshly issued account token is stored under the pepper hash", async () => {
    const raw = await createAccountToken(userId, AccountTokenType.EMAIL_VERIFICATION);
    const row = await prisma.accountToken.findFirst({ where: { userId, usedAt: null }, orderBy: { createdAt: "desc" } });
    assert.equal(row!.tokenHash, await hashToken(raw));
  });
});
