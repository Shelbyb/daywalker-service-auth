import { after, before, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { harness, seed, bearer, ISO, type Harness, type Seeded } from "./license-api-helpers";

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
  a = await seed("A", "desktop");
});

async function license(seats = 2, over: Record<string, unknown> = {}) {
  const res = await h.app.inject({
    method: "PUT",
    url: "/api/v1/licenses",
    headers: bearer(a.secret),
    payload: {
      product_id: a.productId,
      external_customer_id: "user_1",
      plan: "pro",
      features: ["export"],
      seats,
      status: "active",
      current_period_end: ISO(new Date(h.clock.now.getTime() + 30 * DAY)),
      ...over,
    },
  });
  const id = res.json().id as string;
  const key = (await h.app.inject({ method: "POST", url: `/api/v1/licenses/${id}/keys`, headers: bearer(a.secret) })).json();
  return { id, key: key.license_key as string };
}

function activate(key: string, installId: string, extra: Record<string, unknown> = {}) {
  return h.app.inject({
    method: "POST",
    url: "/api/v1/devices",
    headers: bearer(a.publishable),
    payload: { license_key: key, install_id: installId, label: "Mac", app_version: "1.0.0", platform: "darwin-arm64", ...extra },
  });
}

function refresh(body: Record<string, unknown>) {
  return h.app.inject({ method: "POST", url: "/api/v1/refresh-tokens", payload: body });
}

describe("activation", () => {
  it("activates with a normalized key and returns a desktop entitlement with a dev claim", async () => {
    const { key } = await license();
    const messy = key.toLowerCase().replace(/-/g, " ");
    const res = await activate(messy, "install-1");
    assert.equal(res.statusCode, 201);
    const body = res.json();
    assert.match(body.refresh_token, /^rft_[a-z0-9]{16}\./);
    assert.equal(body.seats_used, 1);
    assert.equal(body.seats_allowed, 2);
    const payload = JSON.parse(Buffer.from(body.entitlement.split(".")[1], "base64url").toString());
    assert.equal(payload.dev, body.device_id);
  });

  it("refuses a key that belongs to another product", async () => {
    const other = await seed("Other", "desktop");
    const res = await h.app.inject({
      method: "PUT",
      url: "/api/v1/licenses",
      headers: bearer(other.secret),
      payload: { product_id: other.productId, external_customer_id: "x", plan: "p", features: [], seats: 1, status: "active", current_period_end: ISO(new Date(h.clock.now.getTime() + DAY)) },
    });
    const otherKey = (await h.app.inject({ method: "POST", url: `/api/v1/licenses/${res.json().id}/keys`, headers: bearer(other.secret) })).json();
    const r = await activate(otherKey.license_key, "install-x");
    assert.equal(r.statusCode, 401);
    assert.equal(r.json().error.code, "invalid_license_key");
  });

  it("the same install_id is idempotent: one device, and the old refresh token stops working", async () => {
    const { key } = await license(2);
    const first = (await activate(key, "install-1")).json();
    const again = await activate(key, "install-1");
    assert.equal(again.statusCode, 201);
    assert.equal(again.json().device_id, first.device_id);
    assert.equal(again.json().seats_used, 1);
    const old = await refresh({ refresh_token: first.refresh_token, device_id: first.device_id, install_id: "install-1" });
    assert.equal(old.statusCode, 401);
    assert.equal(old.json().error.code, "refresh_reused");
  });

  it("a new install over the seat cap inserts nothing and lists the active devices", async () => {
    const { key } = await license(1);
    await activate(key, "install-1");
    const res = await activate(key, "install-2");
    assert.equal(res.statusCode, 409);
    const err = res.json().error;
    assert.equal(err.code, "seat_limit");
    assert.equal(err.seats_used, 1);
    assert.equal(err.seats_allowed, 1);
    assert.equal(err.devices.length, 1);
  });

  it("refuses browser requests with an Origin header", async () => {
    const { key } = await license();
    const res = await h.app.inject({
      method: "POST",
      url: "/api/v1/devices",
      headers: { ...bearer(a.publishable), origin: "https://shop.example.com" },
      payload: { license_key: key, install_id: "install-1" },
    });
    assert.equal(res.statusCode, 403);
    assert.equal(res.json().error.code, "browser_origin_not_allowed");
  });
});

describe("refresh", () => {
  it("rotates the refresh token and issues a new entitlement from the current row", async () => {
    const { key, id } = await license();
    const act = (await activate(key, "install-1")).json();
    await h.app.inject({ method: "PUT", url: "/api/v1/licenses", headers: bearer(a.secret), payload: { product_id: a.productId, external_customer_id: "user_1", plan: "enterprise", features: ["export", "sso"], seats: 2, status: "active", current_period_end: ISO(new Date(h.clock.now.getTime() + 60 * DAY)) } });
    const res = await refresh({ refresh_token: act.refresh_token, device_id: act.device_id, install_id: "install-1" });
    assert.equal(res.statusCode, 200);
    const body = res.json();
    assert.notEqual(body.refresh_token, act.refresh_token);
    const payload = JSON.parse(Buffer.from(body.entitlement.split(".")[1], "base64url").toString());
    assert.equal(payload.plan, "enterprise");
    assert.deepEqual(payload.features, ["export", "sso"]);
    assert.equal(id.startsWith("lic_"), true);
  });

  it("replaying a rotated token kills the family, deactivates the device, and returns refresh_reused", async () => {
    const { key } = await license();
    const act = (await activate(key, "install-1")).json();
    const first = await refresh({ refresh_token: act.refresh_token, device_id: act.device_id, install_id: "install-1" });
    const newToken = first.json().refresh_token;
    const replay = await refresh({ refresh_token: act.refresh_token, device_id: act.device_id, install_id: "install-1" });
    assert.equal(replay.statusCode, 401);
    assert.equal(replay.json().error.code, "refresh_reused");
    // The newest token in the family is dead too.
    const after = await refresh({ refresh_token: newToken, device_id: act.device_id, install_id: "install-1" });
    assert.equal(after.statusCode, 401);
    const device = await h.db.licenseDevice.findUnique({ where: { id: act.device_id } });
    assert.equal(device?.status, "deactivated");
  });

  it("a different install_id returns device_mismatch and deactivates the device", async () => {
    const { key } = await license();
    const act = (await activate(key, "install-1")).json();
    const res = await refresh({ refresh_token: act.refresh_token, device_id: act.device_id, install_id: "install-OTHER" });
    assert.equal(res.statusCode, 409);
    assert.equal(res.json().error.code, "device_mismatch");
    const device = await h.db.licenseDevice.findUnique({ where: { id: act.device_id } });
    assert.equal(device?.status, "deactivated");
  });

  it("past_due inside grace refreshes; past grace returns license_inactive", async () => {
    const { key, id } = await license();
    const act = (await activate(key, "install-1")).json();
    const pastDue = (await h.app.inject({
      method: "PUT",
      url: "/api/v1/licenses",
      headers: bearer(a.secret),
      payload: { product_id: a.productId, external_customer_id: "user_1", plan: "pro", features: [], seats: 2, status: "past_due", current_period_end: ISO(new Date(h.clock.now.getTime() - DAY)) },
    })).json();
    assert.equal(pastDue.id, id);
    const inside = await refresh({ refresh_token: act.refresh_token, device_id: act.device_id, install_id: "install-1" });
    assert.equal(inside.statusCode, 200);
    h.advance(5 * DAY);
    const outside = await refresh({ refresh_token: inside.json().refresh_token, device_id: act.device_id, install_id: "install-1" });
    assert.equal(outside.statusCode, 402);
    assert.equal(outside.json().error.code, "license_inactive");
  });

  it("an unknown or malformed refresh token is invalid_token", async () => {
    const res = await refresh({ refresh_token: "rft_nope.xxx", device_id: "dev_x", install_id: "i" });
    assert.equal(res.statusCode, 401);
    assert.equal(res.json().error.code, "invalid_token");
  });
});

describe("seat deactivation", () => {
  it("the vendor deactivates a seat and that device's refresh stops", async () => {
    const { key } = await license();
    const act = (await activate(key, "install-1")).json();
    const res = await h.app.inject({ method: "PATCH", url: `/api/v1/devices/${act.device_id}`, headers: bearer(a.secret), payload: { status: "deactivated" } });
    assert.equal(res.statusCode, 200);
    const r = await refresh({ refresh_token: act.refresh_token, device_id: act.device_id, install_id: "install-1" });
    assert.equal(r.statusCode, 401);
  });
});
