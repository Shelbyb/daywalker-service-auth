import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import prisma from "../lib/prisma";
import { pruneOldData } from "../lib/maintenance";
import { MAX_ATTEMPTS } from "../lib/license/webhooks";
import { createTestSession } from "./helpers";

const DAY = 24 * 60 * 60 * 1000;
// A fixed clock: "old" is 60 days before it, "recent" is 2 days before it.
const NOW = new Date("2027-06-01T00:00:00Z");
const OLD = new Date(NOW.getTime() - 60 * DAY);
const RECENT = new Date(NOW.getTime() - 2 * DAY);

let accountId = "";
let productId = "";
let customerId = "";
let licenseId = "";
let deviceId = "";
let endpointId = "";
let userId = "";
const ids: { oldFamily: string; recentFamily: string; oldToken: string; recentToken: string; oldKey: string; recentKey: string; oldMfa: string; recentMfa: string } = {
  oldFamily: "", recentFamily: "", oldToken: "", recentToken: "", oldKey: "", recentKey: "", oldMfa: "", recentMfa: "",
};
const deliveries = { delivered_old: "", delivered_recent: "", abandoned_old: "", abandoned_recent: "", retrying_old: "" };
const inbound = { old: "", recent: "" };
const licenseAudit = { old: "", recent: "" };

describe("retention for license and token tables", () => {
  before(async () => {
    const { user } = await createTestSession("USER", "retention");
    userId = user.id;
    accountId = crypto.randomUUID();
    productId = crypto.randomUUID();
    customerId = crypto.randomUUID();
    licenseId = crypto.randomUUID();
    deviceId = crypto.randomUUID();
    endpointId = crypto.randomUUID();
    await prisma.licenseAccount.create({ data: { id: accountId, name: "Retention account" } });
    await prisma.licenseProduct.create({ data: { id: productId, accountId, name: "Retention product", channels: "both" } });
    await prisma.licenseCustomer.create({ data: { id: customerId, accountId, externalId: "ret-1" } });
    await prisma.license.create({
      data: { id: licenseId, accountId, productId, customerId, plan: "pro", seats: 1, status: "active", currentPeriodEnd: new Date("2030-01-01Z") },
    });
    await prisma.licenseDevice.create({ data: { id: deviceId, licenseId, installId: "install-1", status: "active" } });
    await prisma.licenseWebhookEndpoint.create({ data: { id: endpointId, accountId, url: "https://hooks.example.com/r", secretEnc: "x" } });

    const mk = (label: string, data: Partial<Parameters<typeof prisma.licenseWebhookDelivery.create>[0]["data"]>) => {
      const id = crypto.randomUUID();
      deliveries[label as keyof typeof deliveries] = id;
      return prisma.licenseWebhookDelivery.create({
        data: { id, endpointId, eventId: `evt_${label}`, type: "license.updated", payload: {}, attempts: 0, nextAttemptAt: NOW, ...data } as never,
      });
    };
    await mk("delivered_old", { attempts: 1, deliveredAt: OLD, createdAt: OLD });
    await mk("delivered_recent", { attempts: 1, deliveredAt: RECENT, createdAt: RECENT });
    await mk("abandoned_old", { attempts: MAX_ATTEMPTS, createdAt: OLD });
    await mk("abandoned_recent", { attempts: MAX_ATTEMPTS, createdAt: RECENT });
    // Old but still retrying: must stay, it has not been given up on.
    await mk("retrying_old", { attempts: 3, createdAt: OLD });

    for (const [key, when] of [["old", OLD], ["recent", RECENT]] as const) {
      const id = crypto.randomUUID();
      inbound[key] = id;
      await prisma.licenseInboundWebhookEvent.create({ data: { id, accountId, eventId: `in_${key}`, receivedAt: when } });
      const aid = crypto.randomUUID();
      licenseAudit[key] = aid;
      // License audit follows the audit-log setting (365 days by default), so the old one must be older than that.
      const auditWhen = key === "old" ? new Date(NOW.getTime() - 400 * DAY) : when;
      await prisma.licenseAuditEvent.create({ data: { id: aid, accountId, type: "license.activated", createdAt: auditWhen } });
    }

    const fam = (suffix: string, expiresAt: Date) => {
      const id = crypto.randomUUID();
      return prisma.refreshTokenFamily.create({
        data: { id, tokenId: `tok_${suffix}`, keyId: "k", domain: "license", scope: [], currentJti: `j_${suffix}`, expiresAt },
      }).then(() => id);
    };
    ids.oldFamily = await fam("old", OLD);
    ids.recentFamily = await fam("recent", new Date(NOW.getTime() + 30 * DAY));
    for (const [key, familyId, expires] of [["oldToken", ids.oldFamily, OLD], ["recentToken", ids.recentFamily, new Date(NOW.getTime() + 30 * DAY)]] as const) {
      const id = crypto.randomUUID();
      ids[key] = id;
      await prisma.licenseRefreshToken.create({
        data: { id, licenseId, deviceId, familyId, tokenHash: crypto.randomUUID(), expiresAt: expires },
      });
    }

    for (const [key, expires] of [["oldKey", OLD], ["recentKey", new Date(NOW.getTime() + DAY)]] as const) {
      const id = crypto.randomUUID();
      ids[key] = id;
      await prisma.idempotencyKey.create({
        data: { id, scope: "retention", key: id, route: "/t", requestHash: "h", expiresAt: expires },
      });
    }

    for (const [key, createdAt] of [["oldMfa", OLD], ["recentMfa", RECENT]] as const) {
      const id = crypto.randomUUID();
      ids[key] = id;
      await prisma.emailMfaCode.create({ data: { id, userId, codeHash: "h", expiresAt: new Date(createdAt.getTime() + 600_000), createdAt } });
    }
  });

  after(async () => {
    await prisma.licenseRefreshToken.deleteMany({ where: { licenseId } });
    await prisma.licenseDevice.deleteMany({ where: { licenseId } });
    await prisma.license.deleteMany({ where: { accountId } });
    await prisma.licenseWebhookDelivery.deleteMany({ where: { endpointId } });
    await prisma.licenseWebhookEndpoint.deleteMany({ where: { accountId } });
    await prisma.licenseInboundWebhookEvent.deleteMany({ where: { accountId } });
    await prisma.licenseAuditEvent.deleteMany({ where: { accountId } });
    await prisma.licenseCustomer.deleteMany({ where: { accountId } });
    await prisma.licenseProduct.deleteMany({ where: { accountId } });
    await prisma.licenseAccount.deleteMany({ where: { id: accountId } });
    await prisma.emailMfaCode.deleteMany({ where: { userId } });
    await prisma.refreshTokenFamily.deleteMany({ where: { id: { in: [ids.oldFamily, ids.recentFamily] } } });
    await prisma.idempotencyKey.deleteMany({ where: { scope: "retention" } });
  });

  it("removes old delivered and abandoned webhook deliveries, and keeps recent and still-retrying ones", async () => {
    await pruneOldData(NOW);
    const left = new Set((await prisma.licenseWebhookDelivery.findMany({ where: { endpointId }, select: { id: true } })).map((r) => r.id));
    assert.ok(!left.has(deliveries.delivered_old));
    assert.ok(!left.has(deliveries.abandoned_old));
    assert.ok(left.has(deliveries.delivered_recent));
    assert.ok(left.has(deliveries.abandoned_recent));
    assert.ok(left.has(deliveries.retrying_old), "a delivery still being retried must not be pruned");
  });

  it("removes old inbound vendor events and license audit events only", async () => {
    await pruneOldData(NOW);
    assert.equal(await prisma.licenseInboundWebhookEvent.count({ where: { id: inbound.old } }), 0);
    assert.equal(await prisma.licenseInboundWebhookEvent.count({ where: { id: inbound.recent } }), 1);
    assert.equal(await prisma.licenseAuditEvent.count({ where: { id: licenseAudit.old } }), 0);
    assert.equal(await prisma.licenseAuditEvent.count({ where: { id: licenseAudit.recent } }), 1);
  });

  it("removes expired refresh tokens and their families, and keeps live ones", async () => {
    await pruneOldData(NOW);
    assert.equal(await prisma.licenseRefreshToken.count({ where: { id: ids.oldToken } }), 0);
    assert.equal(await prisma.licenseRefreshToken.count({ where: { id: ids.recentToken } }), 1);
    assert.equal(await prisma.refreshTokenFamily.count({ where: { id: ids.oldFamily } }), 0);
    assert.equal(await prisma.refreshTokenFamily.count({ where: { id: ids.recentFamily } }), 1);
  });

  it("removes expired idempotency keys and old email codes", async () => {
    await pruneOldData(NOW);
    assert.equal(await prisma.idempotencyKey.count({ where: { id: ids.oldKey } }), 0);
    assert.equal(await prisma.idempotencyKey.count({ where: { id: ids.recentKey } }), 1);
    assert.equal(await prisma.emailMfaCode.count({ where: { id: ids.oldMfa } }), 0);
    assert.equal(await prisma.emailMfaCode.count({ where: { id: ids.recentMfa } }), 1);
  });
});
