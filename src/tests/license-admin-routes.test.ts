import { test } from "node:test";
import assert from "node:assert/strict";
import { POST as createAccount, GET as listAccounts } from "../app/api/v1/admin/licensing/accounts/route";
import { POST as createEndpoint } from "../app/api/v1/admin/licensing/accounts/[accountId]/webhook-endpoints/route";

const BASE = "https://platform.example.com";

function req(method: string, path: string, headers: Record<string, string> = {}, body?: unknown) {
  return new Request(`${BASE}${path}`, {
    method,
    headers: { "content-type": "application/json", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

// Admin routes are cookie-authenticated. These tests cover the two refusals that happen before any database work.

test("admin POST from a foreign origin is refused before authentication", async () => {
  const res = await createAccount(req("POST", "/api/v1/admin/licensing/accounts", { origin: "https://evil.example" }, { name: "x" }));
  assert.equal(res.status, 403);
  const body = await res.json();
  assert.equal(body.error.code, "forbidden");
});

test("admin POST to webhook endpoints from a foreign origin is refused", async () => {
  const res = await createEndpoint(
    req("POST", "/api/v1/admin/licensing/accounts/a/webhook-endpoints", { origin: "https://evil.example" }, { url: "https://x.example/h" }),
    { params: Promise.resolve({ accountId: "a" }) }
  );
  assert.equal(res.status, 403);
});

test("admin POST with the platform's own origin but no session is unauthenticated", async () => {
  const res = await createAccount(req("POST", "/api/v1/admin/licensing/accounts", { origin: BASE }, { name: "x" }));
  assert.equal(res.status, 401);
});

test("admin POST with no Origin header (same-origin fetch or non-browser) reaches authentication", async () => {
  const res = await createAccount(req("POST", "/api/v1/admin/licensing/accounts", {}, { name: "x" }));
  assert.equal(res.status, 401);
});

test("admin GET is not subject to the origin check and requires a session", async () => {
  const res = await listAccounts(req("GET", "/api/v1/admin/licensing/accounts", { origin: "https://evil.example" }));
  assert.equal(res.status, 401);
});
