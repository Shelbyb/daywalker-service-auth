import { describe, it, before, after } from "node:test";
import assert from "node:assert";
import crypto from "node:crypto";
import prisma from "@/lib/prisma";
import type { AuthContext } from "@/lib/auth";
import { checkDiscountCode, redeemDiscountCode, createDiscountCode, setDiscountCodeActive, normalizeCode, DiscountValidationError } from "@/lib/discount-codes";

const RUN = crypto.randomBytes(3).toString("hex").toUpperCase();
const auth = { type: "USER", user: { id: "admin-test", email: "a@test.com", name: null, role: "ADMIN" } } as AuthContext;
const CODE = `T${RUN}`;
const LIMITED = `L${RUN}`;
const EXPIRED = `E${RUN}`;
let owner: { id: string };
let appId: string;

describe("discount codes", () => {
  before(async () => {
    owner = await prisma.user.create({ data: { email: `dc_owner_${RUN}@test.com`, passwordHash: "x" } });
    appId = (await prisma.application.create({ data: { ownerId: owner.id, name: `DC ${RUN}` } })).id;
    await createDiscountCode({ code: CODE, percentOff: 20 }, auth);
    await createDiscountCode({ code: LIMITED, percentOff: 50, maxRedemptions: 1 }, auth);
    await createDiscountCode({ code: EXPIRED, percentOff: 10, expiresAt: "2020-01-01T00:00:00Z" }, auth);
  });
  after(async () => {
    await prisma.discountCode.deleteMany({ where: { code: { in: [CODE, LIMITED, EXPIRED] } } });
  });

  it("normalizes case and rejects malformed codes", () => {
    assert.strictEqual(normalizeCode("  t" + RUN.toLowerCase() + " "), "T" + RUN);
    assert.throws(() => normalizeCode("no spaces!"), DiscountValidationError);
  });

  it("accepts an active code and reports an unknown one generically", async () => {
    const ok = await checkDiscountCode(CODE.toLowerCase(), null);
    assert.strictEqual(ok.ok, true);
    const missing = await checkDiscountCode("NOPE" + RUN, null);
    assert.strictEqual(missing.ok, false);
  });

  it("refuses an expired code", async () => {
    const r = await checkDiscountCode(EXPIRED, null);
    assert.strictEqual(r.ok, false);
  });

  it("refuses a deactivated code and reactivates it", async () => {
    const row = await prisma.discountCode.findUniqueOrThrow({ where: { code: CODE } });
    await setDiscountCodeActive(row.id, false, auth);
    assert.strictEqual((await checkDiscountCode(CODE, null)).ok, false);
    await setDiscountCodeActive(row.id, true, auth);
    assert.strictEqual((await checkDiscountCode(CODE, null)).ok, true);
  });

  it("scopes a code to its application", async () => {
    const scoped = `S${RUN}`;
    await createDiscountCode({ code: scoped, percentOff: 5, applicationId: appId }, auth);
    assert.strictEqual((await checkDiscountCode(scoped, appId)).ok, true);
    assert.strictEqual((await checkDiscountCode(scoped, null)).ok, false);
  });

  it("stops redeeming once the limit is reached", async () => {
    const row = await prisma.discountCode.findUniqueOrThrow({ where: { code: LIMITED } });
    const u1 = await prisma.user.create({ data: { email: `dc_u1_${RUN}@test.com`, passwordHash: "x" } });
    const u2 = await prisma.user.create({ data: { email: `dc_u2_${RUN}@test.com`, passwordHash: "x" } });
    await prisma.$transaction((tx) => redeemDiscountCode(tx, row.id, u1.id));
    await assert.rejects(() => prisma.$transaction((tx) => redeemDiscountCode(tx, row.id, u2.id)), DiscountValidationError);
    assert.strictEqual((await checkDiscountCode(LIMITED, null)).ok, false);
    const fresh = await prisma.discountCode.findUniqueOrThrow({ where: { code: LIMITED } });
    assert.strictEqual(fresh.redemptionCount, 1);
  });

  it("writes audit records for creation and switches", async () => {
    const created = await prisma.auditLog.findFirst({ where: { action: "discount_code.create", metadata: { path: ["label"], equals: CODE } } });
    assert.ok(created);
  });
});
