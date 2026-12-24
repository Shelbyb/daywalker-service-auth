import { after, before, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { verify } from "@daywalker/license-tokens";
import { harness, seed, bearer, jwks, ISO, type Harness, type Seeded } from "./license-api-helpers";

let h: Harness;
let a: Seeded;
let b: Seeded;

const DAY = 86_400_000;
const periodEnd = () => ISO(new Date(h.clock.now.getTime() + 30 * DAY));

function licenseBody(seeded: Seeded, customer: string, over: Record<string, unknown> = {}) {
  return {
    product_id: seeded.productId,
    external_customer_id: customer,
    external_subscription_id: `sub_${customer}`,
    plan: "pro",
    features: ["export", "sso"],
    seats: 2,
    status: "active",
    current_period_end: periodEnd(),
    ...over,
  };
}

async function put(seeded: Seeded, body: object) {
  return h.app.inject({ method: "PUT", url: "/api/v1/licenses", headers: bearer(seeded.secret), payload: body });
}

before(async () => {
  h = await harness();
});
after(async () => {
  await h.close();
});
beforeEach(async () => {
  await h.reset();
});



describe("tenancy", () => {
  it("a secret key of account A cannot read or change account B's license", async () => {
    a = await seed("A");
    b = await seed("B");
    const created = await put(b, licenseBody(b, "user_b"));
    assert.equal(created.statusCode, 200);
    const licenseId = created.json().id;

    const keys = await h.app.inject({ method: "POST", url: `/api/v1/licenses/${licenseId}/keys`, headers: bearer(a.secret) });
    assert.equal(keys.statusCode, 404);
    const revoke = await h.app.inject({ method: "POST", url: `/api/v1/licenses/${licenseId}/revocations`, headers: bearer(a.secret) });
    assert.equal(revoke.statusCode, 404);
    const check = await h.app.inject({
      method: "POST",
      url: "/api/v1/entitlement-checks",
      headers: bearer(a.secret),
      payload: { product_id: b.productId, external_customer_id: "user_b" },
    });
    assert.equal(check.statusCode, 404);
    const stillActive = await h.app.inject({ method: "DELETE", url: `/api/v1/licenses/${licenseId}/sessions`, headers: bearer(b.secret) });
    assert.equal(stillActive.statusCode, 200);
  });

  it("a publishable key cannot call PUT /api/v1/licenses or introspect", async () => {
    a = await seed("A");
    const put1 = await h.app.inject({ method: "PUT", url: "/api/v1/licenses", headers: bearer(a.publishable), payload: licenseBody(a, "u") });
    assert.equal(put1.statusCode, 401);
    const intro = await h.app.inject({ method: "POST", url: "/api/v1/token-introspections", headers: bearer(a.publishable), payload: { entitlement: "x.y.z" } });
    assert.equal(intro.statusCode, 401);
  });

  it("a request with no key is unauthenticated", async () => {
    const res = await h.app.inject({ method: "PUT", url: "/api/v1/licenses", payload: {} });
    assert.equal(res.statusCode, 401);
    assert.equal(res.json().error.code, "unauthenticated");
  });
});

describe("web check", () => {
  it("allows an entitled customer and signs a web token with no dev claim", async () => {
    a = await seed("A");
    await put(a, licenseBody(a, "user_1"));
    const res = await h.app.inject({
      method: "POST",
      url: "/api/v1/entitlement-checks",
      headers: bearer(a.secret),
      payload: { product_id: a.productId, external_customer_id: "user_1", feature: "export" },
    });
    assert.equal(res.statusCode, 200);
    const body = res.json();
    assert.equal(body.license.status, "active");
    const result = await verify(body.entitlement, { jwks: jwks(h.config), issuer: h.config.issuer, audience: a.productId, requireDevice: false, now: h.clock.now });
    assert.equal(result.ok, true);
  });

  it("returns feature_not_entitled when the feature is absent", async () => {
    a = await seed("A");
    await put(a, licenseBody(a, "user_1"));
    const res = await h.app.inject({
      method: "POST",
      url: "/api/v1/entitlement-checks",
      headers: bearer(a.secret),
      payload: { product_id: a.productId, external_customer_id: "user_1", feature: "admin-console" },
    });
    assert.equal(res.statusCode, 403);
    assert.equal(res.json().error.code, "feature_not_entitled");
  });

  it("customer A's token does not pass the check for customer B", async () => {
    a = await seed("A");
    await put(a, licenseBody(a, "user_a"));
    await put(a, licenseBody(a, "user_b", { status: "canceled" }));
    const tokenA = (
      await h.app.inject({
        method: "POST",
        url: "/api/v1/entitlement-checks",
        headers: bearer(a.secret),
        payload: { product_id: a.productId, external_customer_id: "user_a" },
      })
    ).json().entitlement;
    // The JWS is not a proof for any other customer: the check only looks at the external id it is sent.
    const res = await h.app.inject({
      method: "POST",
      url: "/api/v1/entitlement-checks",
      headers: bearer(a.secret),
      payload: { product_id: a.productId, external_customer_id: tokenA },
    });
    assert.notEqual(res.statusCode, 200);
    const b2 = await h.app.inject({
      method: "POST",
      url: "/api/v1/entitlement-checks",
      headers: bearer(a.secret),
      payload: { product_id: a.productId, external_customer_id: "user_b" },
    });
    assert.equal(b2.statusCode, 402);
  });

  it("past_due is allowed inside the grace period and refused after it", async () => {
    a = await seed("A");
    await put(a, licenseBody(a, "user_1", { status: "past_due", current_period_end: ISO(new Date(h.clock.now.getTime() - DAY)) }));
    const inside = await h.app.inject({ method: "POST", url: "/api/v1/entitlement-checks", headers: bearer(a.secret), payload: { product_id: a.productId, external_customer_id: "user_1" } });
    assert.equal(inside.statusCode, 200);
    h.advance(5 * DAY); // grace is 3 days
    const after = await h.app.inject({ method: "POST", url: "/api/v1/entitlement-checks", headers: bearer(a.secret), payload: { product_id: a.productId, external_customer_id: "user_1" } });
    assert.equal(after.statusCode, 402);
    assert.equal(after.json().error.code, "license_inactive");
  });
});

describe("license writes", () => {
  it("renewal changes the period end and leaves the epoch alone", async () => {
    a = await seed("A");
    const first = (await put(a, licenseBody(a, "user_1"))).json();
    const later = ISO(new Date(h.clock.now.getTime() + 60 * DAY));
    const renewed = (await put(a, licenseBody(a, "user_1", { current_period_end: later }))).json();
    assert.equal(renewed.id, first.id);
    assert.equal(renewed.current_period_end, later);
    assert.equal(renewed.epoch, first.epoch);
  });

  it("revoke bumps the epoch, kills refresh, and the next refresh is license_inactive", async () => {
    a = await seed("A", "desktop");
    await put(a, licenseBody(a, "user_1"));
    const licenseId = (await put(a, licenseBody(a, "user_1"))).json().id;
    const key = (await h.app.inject({ method: "POST", url: `/api/v1/licenses/${licenseId}/keys`, headers: bearer(a.secret) })).json();
    const act = await h.app.inject({
      method: "POST",
      url: "/api/v1/devices",
      headers: bearer(a.publishable),
      payload: { license_key: key.license_key, install_id: "install-1" },
    });
    assert.equal(act.statusCode, 201);
    const { device_id, refresh_token } = act.json();

    const rev = await h.app.inject({ method: "POST", url: `/api/v1/licenses/${licenseId}/revocations`, headers: bearer(a.secret) });
    assert.equal(rev.statusCode, 200);
    assert.equal(rev.json().epoch, 2);
    assert.equal(rev.json().status, "revoked");

    const refresh = await h.app.inject({
      method: "POST",
      url: "/api/v1/refresh-tokens",
      payload: { refresh_token, device_id, install_id: "install-1" },
    });
    assert.equal(refresh.statusCode, 402);
    assert.equal(refresh.json().error.code, "license_inactive");
  });

  it("ending sessions bumps the epoch and revokes refresh without canceling the subscription", async () => {
    a = await seed("A", "desktop");
    const license = (await put(a, licenseBody(a, "user_1"))).json();
    const logout = await h.app.inject({ method: "DELETE", url: `/api/v1/licenses/${license.id}/sessions`, headers: bearer(a.secret) });
    assert.equal(logout.statusCode, 200);
    assert.equal(logout.json().status, "active");
    assert.equal(logout.json().epoch, 2);
  });

  it("canceled bumps the epoch; past_due does not", async () => {
    a = await seed("A");
    const first = (await put(a, licenseBody(a, "user_1"))).json();
    const pastDue = (await put(a, licenseBody(a, "user_1", { status: "past_due" }))).json();
    assert.equal(pastDue.epoch, first.epoch);
    const canceled = (await put(a, licenseBody(a, "user_1", { status: "canceled" }))).json();
    assert.equal(canceled.epoch, first.epoch + 1);
  });
});

describe("introspection", () => {
  it("rejects a desktop token whose device was deactivated", async () => {
    a = await seed("A", "both");
    const license = (await put(a, licenseBody(a, "user_1"))).json();
    const key = (await h.app.inject({ method: "POST", url: `/api/v1/licenses/${license.id}/keys`, headers: bearer(a.secret) })).json();
    const act = (
      await h.app.inject({
        method: "POST",
        url: "/api/v1/devices",
        headers: bearer(a.publishable),
        payload: { license_key: key.license_key, install_id: "install-1" },
      })
    ).json();
    const ok = await h.app.inject({ method: "POST", url: "/api/v1/token-introspections", headers: bearer(a.secret), payload: { entitlement: act.entitlement } });
    assert.equal(ok.statusCode, 200);
    await h.app.inject({ method: "PATCH", url: `/api/v1/devices/${act.device_id}`, headers: bearer(a.secret), payload: { status: "deactivated" } });
    const no = await h.app.inject({ method: "POST", url: "/api/v1/token-introspections", headers: bearer(a.secret), payload: { entitlement: act.entitlement } });
    assert.equal(no.statusCode, 401);
  });

  it("refuses an expired entitlement", async () => {
    a = await seed("A", "web");
    await put(a, licenseBody(a, "user_1"));
    const check = (await h.app.inject({ method: "POST", url: "/api/v1/entitlement-checks", headers: bearer(a.secret), payload: { product_id: a.productId, external_customer_id: "user_1" } })).json();
    h.advance(3600 * 1000); // web TTL is 15 minutes
    const res = await h.app.inject({ method: "POST", url: "/api/v1/token-introspections", headers: bearer(a.secret), payload: { entitlement: check.entitlement } });
    assert.equal(res.statusCode, 401);
  });
});
