import { after, before, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { harness, seed, bearer, ISO, type Harness, type Seeded } from "./license-api-helpers";
import { sha256 } from "../lib/license/crypto";
import { prisma } from "@/lib/prisma";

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

async function activated() {
  const res = await h.app.inject({
    method: "PUT",
    url: "/api/v1/licenses",
    headers: bearer(a.secret),
    payload: {
      product_id: a.productId,
      external_customer_id: "user_hash",
      plan: "pro",
      features: [],
      seats: 2,
      status: "active",
      current_period_end: ISO(new Date(h.clock.now.getTime() + 30 * DAY)),
    },
  });
  const id = res.json().id as string;
  const key = (await h.app.inject({ method: "POST", url: `/api/v1/licenses/${id}/keys`, headers: bearer(a.secret) })).json().license_key as string;
  const act = await h.app.inject({
    method: "POST",
    url: "/api/v1/devices",
    headers: bearer(a.publishable),
    payload: { license_key: key, install_id: "install-h", label: "Mac", app_version: "1.0.0", platform: "darwin-arm64" },
  });
  return act.json() as { refresh_token: string; device_id: string };
}

function refresh(token: string, deviceId: string) {
  return h.app.inject({
    method: "POST",
    url: "/api/v1/refresh-tokens",
    payload: { refresh_token: token, device_id: deviceId, install_id: "install-h" },
  });
}

describe("refresh tokens are stored as a keyed hash", () => {
  it("a new token is stored as an HMAC, not as its unkeyed SHA-256", async () => {
    const { refresh_token } = await activated();
    const row = await prisma.licenseRefreshToken.findUniqueOrThrow({ where: { id: refresh_token.split(".")[0] } });
    assert.notEqual(row.tokenHash, sha256(refresh_token), "not the unkeyed digest");
    assert.match(row.tokenHash, /^[0-9a-f]{64}$/);
  });

  it("refreshes, and the rotated token is also stored keyed", async () => {
    const { refresh_token, device_id } = await activated();
    const res = await refresh(refresh_token, device_id);
    assert.equal(res.statusCode, 200);
    const next = res.json().refresh_token as string;
    const row = await prisma.licenseRefreshToken.findUniqueOrThrow({ where: { id: next.split(".")[0] } });
    assert.notEqual(row.tokenHash, sha256(next));
  });

  it("a row still holding the old unkeyed digest is accepted, and rotates to a keyed row", async () => {
    const { refresh_token, device_id } = await activated();
    const id = refresh_token.split(".")[0];
    await prisma.licenseRefreshToken.update({ where: { id }, data: { tokenHash: sha256(refresh_token) } });
    const res = await refresh(refresh_token, device_id);
    assert.equal(res.statusCode, 200, "a token issued before this change still works");
    const next = res.json().refresh_token as string;
    const nextRow = await prisma.licenseRefreshToken.findUniqueOrThrow({ where: { id: next.split(".")[0] } });
    assert.notEqual(nextRow.tokenHash, sha256(next));
  });

  it("a wrong token with a matching id is refused", async () => {
    const { refresh_token, device_id } = await activated();
    const id = refresh_token.split(".")[0];
    const forged = `${id}.${"A".repeat(43)}`;
    const res = await refresh(forged, device_id);
    assert.equal(res.statusCode, 401);
  });
});
