import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { proxy } from "@/proxy";
import { setOriginBackendsForTests, type OriginQueue } from "@/lib/origin-events";

// The proxy records origin checks for /api/ requests. Keep them in memory so the test doesn't open Valkey.
const memoryQueue: OriginQueue = {
  async push() {},
  async peek() {
    return [];
  },
  async drop() {},
  async length() {
    return 0;
  },
  async tryLock() {
    return false;
  },
  async unlock() {},
  async trimToCap() {},
};
setOriginBackendsForTests(memoryQueue, { async insert() {}, async pruneOlderThan() {} });

const UUID = "01a29347-96a0-7df9-a003-6baefa5b1814";

function req(path: string, method = "GET") {
  return new NextRequest(`http://localhost:3000${path}`, { method });
}

describe("proxy: public storefront paths", () => {
  it("lets signed-out visitors reach the hosted storefront page", async () => {
    const res = await proxy(req(`/store/${UUID}`));
    assert.notEqual(res.status, 307, "must not redirect to /login");
    assert.equal(res.headers.get("location"), null);
  });

  it("lets embeds read the public storefront API without a session", async () => {
    const res = await proxy(req(`/api/v1/apps/${UUID}/storefront`));
    assert.notEqual(res.status, 401);
  });

  it("still requires a session for checkout", async () => {
    const res = await proxy(req(`/api/v1/apps/${UUID}/checkout`, "POST"));
    assert.equal(res.status, 401);
  });

  it("still requires a session for other API routes", async () => {
    const res = await proxy(req(`/api/v1/apps/${UUID}`));
    assert.equal(res.status, 401);
  });
});
