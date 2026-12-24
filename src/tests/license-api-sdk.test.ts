import { after, before, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { DesktopLicense, MemoryKeychain, LicenseError } from "../../packages/desktop-sdk/src/index";
import { ServerLicense, verifyWebhookSignature } from "../../packages/server-sdk/src/index";
import { signPayload } from "../lib/license/crypto";
import { harness, seed, bearer, ISO, type Harness, type Seeded } from "./license-api-helpers";
import { publicJwksFromConfig } from "../lib/license/signing";
import type { Injector } from "./license-api-helpers";

const BASE = "http://license.test";
const DAY = 86_400_000;
let h: Harness;
let a: Seeded;

before(async () => {
  h = await harness();
});
after(async () => {
  await h.close();
});
beforeEach(async () => {
  await h.reset();
  a = await seed("A", "both");
});

/** Routes an SDK's fetch calls into the in-process app, and counts them so offline tests can prove no network use. */
function adapt(app: Injector, counter = { calls: 0, fail: false }): typeof fetch {
  return (async (url: string | URL | Request, init?: RequestInit) => {
    counter.calls += 1;
    if (counter.fail) throw new TypeError("network down");
    const u = new URL(String(url));
    const res = await app.inject({
      method: (init?.method ?? "GET") as "GET",
      url: u.pathname + u.search,
      headers: init?.headers as Record<string, string>,
      payload: init?.body as string | undefined,
    });
    return new Response(res.body, { status: res.statusCode, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
}

async function setup(seats = 2) {
  const put = await h.app.inject({
    method: "PUT",
    url: "/api/v1/licenses",
    headers: bearer(a.secret),
    payload: { product_id: a.productId, external_customer_id: "user_1", plan: "pro", features: ["export"], seats, status: "active", current_period_end: ISO(new Date(h.clock.now.getTime() + 30 * DAY)) },
  });
  const licenseId = put.json().id as string;
  const key = (await h.app.inject({ method: "POST", url: `/api/v1/licenses/${licenseId}/keys`, headers: bearer(a.secret) })).json().license_key as string;
  return { licenseId, key };
}

function desktop(keychain = new MemoryKeychain(), counter?: { calls: number; fail: boolean }) {
  return new DesktopLicense({
    baseUrl: BASE,
    publishableKey: a.publishable,
    jwks: publicJwksFromConfig(h.config) as never,
    issuer: h.config.issuer,
    productId: a.productId,
    keychain,
    fetch: adapt(h.app, counter),
    now: () => new Date(h.clock.now),
    appVersion: "1.4.0",
  });
}

/** Activates a device directly and returns its desktop entitlement, for introspection tests. */
async function desktopEntitlement(key: string): Promise<string> {
  const res = await h.app.inject({
    method: "POST",
    url: "/api/v1/devices",
    headers: bearer(a.publishable),
    payload: { license_key: key, install_id: `install-${Math.random()}` },
  });
  return res.json().entitlement as string;
}

describe("desktop SDK", () => {
  it("activates, verifies before saving, and checks the entitlement locally", async () => {
    const { key } = await setup();
    const keychain = new MemoryKeychain();
    const lic = desktop(keychain);
    const claims = await lic.activate(key, "Shelby's MacBook");
    assert.equal(claims.aud, a.productId);
    assert.ok(await keychain.get("daywalker.refresh_token"));
    const local = await lic.currentEntitlement();
    assert.equal(local?.dev, (await keychain.get("daywalker.device_id")));
  });

  it("a rejected activation writes nothing to the keychain", async () => {
    const keychain = new MemoryKeychain();
    await assert.rejects(desktop(keychain).activate("AAAA-BBBB-CCCC-DDDD", "x"), (err: LicenseError) => err.code === "invalid_license_key");
    assert.equal(await keychain.get("daywalker.refresh_token"), null);
    assert.equal(await keychain.get("daywalker.entitlement"), null);
  });

  it("an expired entitlement is rejected offline, with no network call", async () => {
    const { key } = await setup();
    const counter = { calls: 0, fail: false };
    const keychain = new MemoryKeychain();
    const lic = desktop(keychain, counter);
    await lic.activate(key);
    h.advance(2 * DAY); // desktop TTL is 24 hours
    const before = counter.calls;
    assert.equal(await lic.currentEntitlement(), null);
    assert.equal(counter.calls, before);
  });

  it("refresh runs on launch, and a network failure keeps the current entitlement while it is valid", async () => {
    const { key } = await setup();
    const counter = { calls: 0, fail: false };
    const lic = desktop(new MemoryKeychain(), counter);
    await lic.activate(key);
    counter.fail = true;
    const fresh = await lic.ensureFresh({ launch: true });
    assert.ok(fresh, "the still-valid entitlement is returned");
  });

  it("with the network down and the entitlement expired, the SDK reports an offline license_inactive", async () => {
    const { key } = await setup();
    const counter = { calls: 0, fail: false };
    const lic = desktop(new MemoryKeychain(), counter);
    await lic.activate(key);
    h.advance(2 * DAY);
    counter.fail = true;
    await assert.rejects(lic.ensureFresh({ launch: true }), (err: LicenseError) => err.code === "license_inactive");
  });

  it("refresh rotates the token, and license_inactive clears the secrets", async () => {
    const { key, licenseId } = await setup();
    const keychain = new MemoryKeychain();
    const lic = desktop(keychain);
    await lic.activate(key);
    const before = await keychain.get("daywalker.refresh_token");
    await lic.ensureFresh({ launch: true });
    assert.notEqual(await keychain.get("daywalker.refresh_token"), before);

    await h.app.inject({ method: "POST", url: `/api/v1/licenses/${licenseId}/revocations`, headers: bearer(a.secret) });
    await assert.rejects(lic.ensureFresh({ launch: true }), (err: LicenseError) => err.code === "license_inactive");
    assert.equal(await keychain.get("daywalker.refresh_token"), null);
    assert.equal(await keychain.get("daywalker.entitlement"), null);
  });

  it("a rotated token replayed after a lost response returns refresh_reused and clears the secrets", async () => {
    const { key } = await setup();
    const keychain = new MemoryKeychain();
    const lic = desktop(keychain);
    await lic.activate(key);
    const stale = (await keychain.get("daywalker.refresh_token"))!;
    await lic.ensureFresh({ launch: true }); // server rotates; pretend the response was lost and restore the old token
    await keychain.set("daywalker.refresh_token", stale);
    await assert.rejects(lic.ensureFresh({ launch: true }), (err: LicenseError) => err.code === "refresh_reused");
    assert.equal(await keychain.get("daywalker.refresh_token"), null);
  });

  it("refreshes when under a quarter of the lifetime remains", async () => {
    const { key } = await setup();
    const keychain = new MemoryKeychain();
    const lic = desktop(keychain);
    await lic.activate(key);
    const first = await keychain.get("daywalker.entitlement");
    h.advance(DAY * 0.5);
    const notYet = await lic.ensureFresh();
    assert.equal(await keychain.get("daywalker.entitlement"), first);
    h.advance(DAY * 0.3);
    await lic.ensureFresh();
    assert.notEqual(await keychain.get("daywalker.entitlement"), first);
    assert.ok(notYet);
  });
});

describe("server SDK", () => {
  it("checks a customer, verifies the web entitlement locally, and introspects a desktop one", async () => {
    const { key } = await setup();
    const server = new ServerLicense({ baseUrl: BASE, secretKey: a.secret, productId: a.productId, issuer: h.config.issuer, fetch: adapt(h.app), now: () => new Date(h.clock.now) });
    const check = await server.check("user_1", "export");
    assert.equal((check.license as { plan: string }).plan, "pro");
    assert.ok(await server.verifyLocally(check.entitlement), "web entitlement verifies with the public keys");

    const { license, device_id } = await server.introspect(await desktopEntitlement(key)) as { license: { plan: string }; device_id?: string };
    assert.equal(license.plan, "pro");
    assert.ok(device_id);
    await assert.rejects(server.check("nobody"), (err: { status: number }) => err.status === 404);
  });

  it("verifies webhook signatures and refuses a stale timestamp", () => {
    const secret = "whsec_test";
    const body = '{"id":"evt_1"}';
    const now = Math.floor(Date.now() / 1000);
    const sig = signPayload(secret, now, body);
    assert.equal(verifyWebhookSignature(secret, body, { timestamp: String(now), signature: `t=${now},v1=${sig}` }), true);
    assert.equal(verifyWebhookSignature(secret, body + " ", { timestamp: String(now), signature: `t=${now},v1=${sig}` }), false);
    assert.equal(verifyWebhookSignature(secret, body, { timestamp: String(now - 900), signature: `t=${now - 900},v1=${signPayload(secret, now - 900, body)}` }), false);
  });
});
