import { after, before, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { harness, seed, bearer, ISO, type Harness, type Seeded } from "./license-api-helpers";
import { dispatchDue, openWebhookSecret, parseSignatureHeader, upgradeLegacyWebhookSecrets } from "../lib/license/webhooks";
import { encryptAtRest } from "../lib/license/crypto";
import { signPayload } from "../lib/license/crypto";

let h: Harness;
let a: Seeded;
const DAY = 86_400_000;

before(async () => {
  h = await harness();
});
after(async () => {
  await h.close();
});
beforeEach(async () => {
  await h.reset();
  a = await seed("A", "web");
});

async function endpoint() {
  const res = await h.app.inject({ method: "POST", url: "/api/v1/webhook-endpoints", headers: bearer(a.secret), payload: { url: "https://vendor.example.com/hook" } });
  assert.equal(res.statusCode, 201);
  return res.json() as { id: string; secret: string };
}

function body(over: Record<string, unknown> = {}) {
  return JSON.stringify({
    product_id: a.productId,
    external_customer_id: "user_1",
    plan: "pro",
    features: ["export"],
    seats: 1,
    status: "active",
    current_period_end: ISO(new Date(h.clock.now.getTime() + 30 * DAY)),
    ...over,
  });
}

function signedRequest(ep: { id: string; secret: string }, eventId: string, raw: string, ts = Math.floor(h.clock.now.getTime() / 1000)) {
  return h.app.inject({
    method: "POST",
    url: "/api/v1/vendor-webhook-events",
    headers: {
      "content-type": "application/json",
      "x-webhook-endpoint": ep.id,
      "webhook-id": eventId,
      "webhook-signature": `t=${ts},v1=${signPayload(ep.secret, ts, raw)}`,
    },
    payload: raw,
  });
}

describe("inbound vendor webhooks", () => {
  it("applies a signed license event and refuses a bad signature", async () => {
    const ep = await endpoint();
    const ok = await signedRequest(ep, "evt_1", body());
    assert.equal(ok.statusCode, 200);
    assert.equal(ok.json().duplicate, false);

    const badRes = await h.app.inject({
      method: "POST",
      url: "/api/v1/vendor-webhook-events",
      headers: { "content-type": "application/json", "x-webhook-endpoint": ep.id, "webhook-id": "evt_2", "webhook-signature": `t=${Math.floor(h.clock.now.getTime() / 1000)},v1=${"0".repeat(64)}` },
      payload: body(),
    });
    assert.equal(badRes.statusCode, 401);
    assert.equal(badRes.json().error.code, "invalid_signature");
  });

  it("refuses a timestamp outside the five-minute tolerance", async () => {
    const ep = await endpoint();
    const stale = Math.floor(h.clock.now.getTime() / 1000) - 600;
    const res = await signedRequest(ep, "evt_old", body(), stale);
    assert.equal(res.statusCode, 401);
    assert.equal(res.json().error.code, "invalid_signature");
  });

  it("a replayed event id is a no-op", async () => {
    const ep = await endpoint();
    const raw = body({ plan: "first" });
    await signedRequest(ep, "evt_dup", raw);
    const again = await signedRequest(ep, "evt_dup", body({ plan: "second" }));
    assert.equal(again.statusCode, 200);
    assert.equal(again.json().duplicate, true);
    const lic = await h.db.license.findFirst({ where: { accountId: a.accountId } });
    assert.equal(lic?.plan, "first");
  });

  it("the account comes from the endpoint, not the body", async () => {
    const other = await seed("B", "web");
    const ep = await endpoint();
    const res = await signedRequest(ep, "evt_scope", body({ product_id: other.productId }));
    assert.equal(res.statusCode, 404); // other account's product is not reachable through this endpoint
  });
});

describe("outbound vendor webhooks", () => {
  it("two dispatchers running at once send each due delivery once", async () => {
    const ep = await endpoint();
    await h.app.inject({ method: "PUT", url: "/api/v1/licenses", headers: bearer(a.secret), payload: JSON.parse(body()) });
    const pending = await h.db.licenseWebhookDelivery.count({ where: { endpointId: ep.id, deliveredAt: null } });
    assert.ok(pending >= 1);

    const sentTo: string[] = [];
    const fetchImpl = (async (_url: string, init: RequestInit) => {
      const headers = init.headers as Record<string, string>;
      sentTo.push(headers["webhook-id"]);
      // Hold the request open so the second dispatcher runs while this delivery is in flight.
      await new Promise((r) => setTimeout(r, 50));
      return new Response(null, { status: 200 });
    }) as typeof fetch;

    const ctx = { db: h.db, config: h.config, now: () => new Date(h.clock.now) };
    await Promise.all([dispatchDue(ctx, fetchImpl), dispatchDue(ctx, fetchImpl)]);

    const ids = new Set(sentTo);
    assert.equal(sentTo.length, ids.size, "no delivery id was sent twice");
    const stillPending = await h.db.licenseWebhookDelivery.count({ where: { endpointId: ep.id, deliveredAt: null } });
    assert.equal(stillPending, 0);
  });

  it("queues an event, signs it, and retries with the same event id until delivered", async () => {
    const ep = await endpoint();
    await h.app.inject({ method: "PUT", url: "/api/v1/licenses", headers: bearer(a.secret), payload: JSON.parse(body()) });
    const deliveries = await h.db.licenseWebhookDelivery.findMany({ where: { endpointId: ep.id } });
    assert.ok(deliveries.length >= 1);
    const eventId = deliveries[0].eventId;

    const seen: Array<{ headers: Record<string, string>; body: string }> = [];
    let fail = true;
    const fetchImpl = (async (_url: string, init: RequestInit) => {
      const headers = init.headers as Record<string, string>;
      seen.push({ headers, body: String(init.body) });
      return new Response(null, { status: fail ? 500 : 200 });
    }) as typeof fetch;

    await dispatchDue({ db: h.db, config: h.config, now: () => new Date(h.clock.now) }, fetchImpl);
    assert.equal(seen.length, 1);
    assert.equal(seen[0].headers["webhook-id"], eventId);
    const sig = parseSignatureHeader(seen[0].headers["webhook-signature"])!;
    assert.equal(sig.v1, signPayload(ep.secret, sig.t, seen[0].body));

    // Retry after backoff, now succeeding: same event id, delivered once.
    fail = false;
    h.advance(60 * 60 * 1000);
    await dispatchDue({ db: h.db, config: h.config, now: () => new Date(h.clock.now) }, fetchImpl);
    assert.equal(seen.length, 2);
    assert.equal(seen[1].headers["webhook-id"], eventId);
    const row = await h.db.licenseWebhookDelivery.findFirst({ where: { eventId } });
    assert.ok(row?.deliveredAt);
  });

  it("stores the endpoint secret encrypted, not in plaintext", async () => {
    const ep = await endpoint();
    const row = await h.db.licenseWebhookEndpoint.findUnique({ where: { id: ep.id } });
    assert.ok(!row!.secretEnc.includes(ep.secret));
    assert.equal(openWebhookSecret(row!.secretEnc, h.config.webhookEncryptionKey), ep.secret);
  });

  it("upgrades a legacy webhook secret to the platform format, once, and keeps it readable", async () => {
    const ep = await endpoint();
    // Write the pre-merge form directly: the webhook key's own encryption, as older rows hold it.
    const legacy = encryptAtRest(ep.secret, h.config.webhookEncryptionKey);
    await h.db.licenseWebhookEndpoint.update({ where: { id: ep.id }, data: { secretEnc: legacy } });
    assert.equal(openWebhookSecret(legacy, h.config.webhookEncryptionKey), ep.secret, "legacy row still reads");

    assert.equal(await upgradeLegacyWebhookSecrets(h.db, h.config.webhookEncryptionKey), 1);
    const upgraded = await h.db.licenseWebhookEndpoint.findUnique({ where: { id: ep.id } });
    assert.notEqual(upgraded!.secretEnc, legacy, "row was rewritten");
    assert.equal(openWebhookSecret(upgraded!.secretEnc, h.config.webhookEncryptionKey), ep.secret, "upgraded row reads");
    assert.equal(await upgradeLegacyWebhookSecrets(h.db, h.config.webhookEncryptionKey), 0, "second run is a no-op");
  });
});
