import { after, describe, it } from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { proxy } from "../proxy";
import { valkey } from "@/lib/valkey";

// The middleware sees /v1 paths before the rewrite to /api/v1. License routes must reach the license router;
// the platform's own /v1 routes must still be behind the session check.
async function status(method: string, path: string, headers: Record<string, string> = {}) {
  const res = await proxy(new NextRequest(`https://auth.example.com${path}`, { method, headers }));
  return { status: res.status, location: res.headers.get("location") };
}

// The rate-limit client connects to Valkey on first use. Close it so the test process can exit.
after(() => {
  valkey.disconnect();
});

describe("middleware and the license API", () => {
  const licenseCalls: Array<[string, string, Record<string, string>]> = [
    ["POST", "/api/v1/entitlement-checks", { authorization: "Bearer sk_live_example" }],
    ["POST", "/api/v1/token-introspections", { authorization: "Bearer sk_live_example" }],
    ["POST", "/api/v1/devices", { authorization: "Bearer pk_live_example" }],
    ["POST", "/api/v1/refresh-tokens", {}],
    ["POST", "/api/v1/vendor-webhook-events", { "x-webhook-endpoint": "example" }],
    ["PUT", "/api/v1/customers/cust_1", { authorization: "Bearer sk_live_example" }],
    ["POST", "/api/v1/licenses/lic_1/revocations", { authorization: "Bearer sk_live_example" }],
    ["DELETE", "/api/v1/licenses/lic_1/sessions", { authorization: "Bearer sk_live_example" }],
    ["PATCH", "/api/v1/devices/dev_1", { authorization: "Bearer sk_live_example" }],
    ["GET", "/api/v1/jwks", {}],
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

  it("an unknown /api/v1 path still requires a session", async () => {
    const r = await status("POST", "/api/v1/licenses/lic_1/unknown");
    assert.equal(r.status, 401, "not a license route, so the session check answers");
  });
});
