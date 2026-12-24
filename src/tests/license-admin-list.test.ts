import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import prisma from "../lib/prisma";
import { setSecretsProvider, SECRET_NAMES } from "../lib/secrets";
import { MemorySecrets } from "../lib/secrets/memory";
import { createTestSession } from "./helpers";
import { GET as listLicenses } from "../app/api/v1/admin/licensing/licenses/route";

const BASE = "https://platform.example.com";

function signingJwks() {
  const { privateKey } = crypto.generateKeyPairSync("ed25519");
  const jwk = privateKey.export({ format: "jwk" }) as Record<string, unknown>;
  return JSON.stringify([{ kid: "test-kid", status: "active", privateJwk: { kty: "OKP", crv: "Ed25519", x: jwk.x, d: jwk.d } }]);
}

function request(path: string, token: string) {
  return new Request(`${BASE}${path}`, { method: "GET", headers: { authorization: `Bearer ${token}`, origin: BASE } });
}

let accountId = "";
let productId = "";
const customerIds: string[] = [];
const licenseIds: string[] = [];

describe("license admin list pagination", () => {
  before(async () => {
    setSecretsProvider(
      new MemorySecrets({
        [SECRET_NAMES.licenseSigningKeys]: signingJwks(),
        [SECRET_NAMES.licenseWebhookKey]: crypto.randomBytes(32).toString("base64url"),
        [SECRET_NAMES.licenseKeyPepper]: crypto.randomBytes(32).toString("base64url"),
      })
    );
    accountId = crypto.randomUUID();
    productId = crypto.randomUUID();
    await prisma.licenseAccount.create({ data: { id: accountId, name: "List pagination account" } });
    await prisma.licenseProduct.create({ data: { id: productId, accountId, name: "Pager", channels: "both" } });
    // Five licenses with distinct update times, so the expected order is known.
    const statuses = ["active", "active", "past_due", "canceled", "revoked"] as const;
    for (let i = 0; i < statuses.length; i++) {
      const customerId = crypto.randomUUID();
      customerIds.push(customerId);
      await prisma.licenseCustomer.create({ data: { id: customerId, accountId, externalId: `pager-${i}`, email: `pager-${i}@example.com` } });
      const id = crypto.randomUUID();
      licenseIds.push(id);
      await prisma.license.create({
        data: {
          id,
          accountId,
          productId,
          customerId,
          plan: "pro",
          seats: 1,
          status: statuses[i],
          currentPeriodEnd: new Date("2030-01-01T00:00:00Z"),
          updatedAt: new Date(Date.UTC(2026, 0, 1, 0, 0, i)),
        },
      });
    }
  });

  after(async () => {
    setSecretsProvider(null);
    await prisma.licenseRefreshToken.deleteMany({ where: { licenseId: { in: licenseIds } } }).catch(() => {});
    await prisma.license.deleteMany({ where: { accountId } });
    await prisma.licenseCustomer.deleteMany({ where: { accountId } });
    await prisma.licenseProduct.deleteMany({ where: { accountId } });
    await prisma.licenseAccount.deleteMany({ where: { id: accountId } });
  });

  it("walks every license exactly once, newest first, across pages", async () => {
    const { token } = await createTestSession("ADMIN");
    const seen: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const qs = `limit=2&accountId=${accountId}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;
      const res = await listLicenses(request(`/api/v1/admin/licensing/licenses?${qs}`, token));
      assert.equal(res.status, 200);
      const body = (await res.json()) as { licenses: Array<{ id: string }>; nextCursor: string | null };
      seen.push(...body.licenses.map((l) => l.id));
      cursor = body.nextCursor;
      pages += 1;
      assert.ok(pages <= 5, "pagination did not finish");
    } while (cursor);
    assert.equal(pages, 3);
    assert.deepEqual(seen, [...licenseIds].reverse());
  });

  it("returns counts for the whole account, and filters by status on the server", async () => {
    const { token } = await createTestSession("ADMIN");
    const res = await listLicenses(request(`/api/v1/admin/licensing/licenses?limit=50&accountId=${accountId}&status=active`, token));
    const body = (await res.json()) as { licenses: Array<{ status: string }>; counts: Record<string, number> };
    assert.equal(body.licenses.length, 2);
    assert.ok(body.licenses.every((l) => l.status === "active"));
    assert.deepEqual(body.counts, { active: 2, past_due: 1, canceled: 1, revoked: 1 });
  });

  it("searches every license, not only the loaded page", async () => {
    const { token } = await createTestSession("ADMIN");
    const res = await listLicenses(request(`/api/v1/admin/licensing/licenses?limit=50&accountId=${accountId}&q=pager-4`, token));
    const body = (await res.json()) as { licenses: Array<{ customer: { externalId: string } }> };
    assert.deepEqual(body.licenses.map((l) => l.customer.externalId), ["pager-4"]);
  });

  it("rejects a cursor it did not issue", async () => {
    const { token } = await createTestSession("ADMIN");
    const res = await listLicenses(request(`/api/v1/admin/licensing/licenses?cursor=not-a-cursor`, token));
    assert.equal(res.status, 400);
  });
});
