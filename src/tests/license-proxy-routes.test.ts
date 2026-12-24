import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { proxy } from "../proxy";

// The middleware sees /v1 paths before the rewrite to /api/v1. License routes must reach the license router;
// the platform's own /v1 routes must still be behind the session check.
async function status(method: string, path: string, headers: Record<string, string> = {}) {
  const res = await proxy(new NextRequest(`https://auth.example.com${path}`, { method, headers }));
  return { status: res.status, location: res.headers.get("location") };
}

describe("middleware and the license API", () => {
  const licenseCalls: Array<[string, string, Record<string, string>]> = [
    ["POST", "/v1/entitlements/check", { authorization: "Bearer sk_live_example" }],
    ["POST", "/v1/entitlements/introspect", { authorization: "Bearer sk_live_example" }],
    ["POST", "/v1/devices/activate", { authorization: "Bearer pk_live_example" }],
    ["POST", "/v1/licenses/refresh", {}],
    ["POST", "/v1/webhooks/vendor", { "x-webhook-endpoint": "example" }],
    ["PUT", "/v1/customers/cust_1", { authorization: "Bearer sk_live_example" }],
    ["POST", "/v1/licenses/lic_1/revoke", { authorization: "Bearer sk_live_example" }],
    ["GET", "/v1/jwks", {}],
    ["GET", "/.well-known/jwks.json", {}],
  ];

  for (const [method, path, headers] of licenseCalls) {
    it(`${method} ${path} reaches the license router`, async () => {
      const r = await status(method, path, headers);
      assert.notEqual(r.status, 307, `redirected to ${r.location}`);
      assert.notEqual(r.status, 401);
    });
  }

  it("the platform's own /v1 routes still require a session", async () => {
    const r = await status("GET", "/v1/entitlements");
    assert.equal(r.status, 307);
    assert.match(r.location ?? "", /\/login$/);
  });

  it("an unknown /v1 path still requires a session", async () => {
    const r = await status("POST", "/v1/licenses/lic_1/unknown");
    assert.equal(r.status, 307);
  });
});
