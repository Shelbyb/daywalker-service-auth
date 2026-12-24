import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import prisma from "../lib/prisma";
import { setSecretsProvider, SECRET_NAMES } from "../lib/secrets";
import { MemorySecrets } from "../lib/secrets/memory";
import { createTestSession } from "./helpers";
import { GET as listAccounts, POST as createAccount } from "../app/api/v1/admin/licensing/accounts/route";
import { POST as createEndpoint, GET as listEndpoints } from "../app/api/v1/admin/licensing/accounts/[accountId]/webhook-endpoints/route";

/** Route params as Next passes them: a promise of the path segments. */
const params = (accountId: string) => ({ params: Promise.resolve({ accountId }) });

const BASE = "https://platform.example.com";

function signingJwks() {
  const { privateKey } = crypto.generateKeyPairSync("ed25519");
  const jwk = privateKey.export({ format: "jwk" }) as Record<string, unknown>;
  return JSON.stringify([{ kid: "test-kid", status: "active", privateJwk: { kty: "OKP", crv: "Ed25519", x: jwk.x, d: jwk.d } }]);
}

/** Same-origin request with a session bearer token, the way the admin UI sends it. */
function request(method: string, path: string, token: string, body?: unknown, origin: string | null = BASE) {
  const headers: Record<string, string> = { "content-type": "application/json", authorization: `Bearer ${token}` };
  if (origin) headers.origin = origin;
  return new Request(`${BASE}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
}

const createdAccountIds: string[] = [];

describe("license admin routes with a signed-in session", () => {
  before(() => {
    // Admin routes load the license configuration from secrets. The tests supply in-memory values.
    setSecretsProvider(
      new MemorySecrets({
        [SECRET_NAMES.licenseSigningKeys]: signingJwks(),
        [SECRET_NAMES.licenseWebhookKey]: crypto.randomBytes(32).toString("base64url"),
        [SECRET_NAMES.licenseKeyPepper]: crypto.randomBytes(32).toString("base64url"),
      })
    );
  });

  after(async () => {
    setSecretsProvider(null);
    if (createdAccountIds.length) {
      await prisma.licenseWebhookEndpoint.deleteMany({ where: { accountId: { in: createdAccountIds } } });
      await prisma.licenseAccount.deleteMany({ where: { id: { in: createdAccountIds } } });
    }
  });

  it("an admin session creates an account and sees it in the list", async () => {
    const { token } = await createTestSession("ADMIN");
    const created = await createAccount(request("POST", "/api/v1/admin/licensing/accounts", token, { name: "Session test account" }));
    assert.equal(created.status, 201);
    const account = (await created.json()) as { id: string; name: string };
    createdAccountIds.push(account.id);
    assert.equal(account.name, "Session test account");

    const listed = await listAccounts(request("GET", "/api/v1/admin/licensing/accounts", token));
    assert.equal(listed.status, 200);
    const body = (await listed.json()) as { accounts: Array<{ id: string }> };
    assert.ok(body.accounts.some((a) => a.id === account.id));
  });

  it("a non-admin session is forbidden from creating an account", async () => {
    const { token } = await createTestSession("USER");
    const res = await createAccount(request("POST", "/api/v1/admin/licensing/accounts", token, { name: "Nope" }));
    assert.equal(res.status, 403);
  });

  it("an admin session with a foreign origin is refused even though the session is valid", async () => {
    const { token } = await createTestSession("ADMIN");
    const res = await createAccount(request("POST", "/api/v1/admin/licensing/accounts", token, { name: "Blocked" }, "https://evil.example"));
    assert.equal(res.status, 403);
  });

  it("creates a webhook endpoint, returns the signing secret once, and never lists it", async () => {
    const { token } = await createTestSession("ADMIN");
    const account = await prisma.licenseAccount.create({ data: { id: `acc_test_${Date.now()}`, name: "Webhook test" } });
    createdAccountIds.push(account.id);

    const created = await createEndpoint(request("POST", `/api/v1/admin/licensing/accounts/${account.id}/webhook-endpoints`, token, { url: "https://hooks.example.com/licenses" }), params(account.id));
    assert.equal(created.status, 201);
    const endpoint = (await created.json()) as { id: string; url: string; secret: string };
    assert.match(endpoint.secret, /^whsec_/);
    assert.equal(endpoint.url, "https://hooks.example.com/licenses");

    const listed = await listEndpoints(request("GET", `/api/v1/admin/licensing/accounts/${account.id}/webhook-endpoints`, token), params(account.id));
    assert.equal(listed.status, 200);
    const text = await listed.text();
    assert.ok(text.includes(endpoint.id));
    assert.ok(!text.includes(endpoint.secret), "the secret must not appear in a listing");
  });

  it("refuses a webhook endpoint that is not https", async () => {
    const { token } = await createTestSession("ADMIN");
    const account = await prisma.licenseAccount.create({ data: { id: `acc_test_http_${Date.now()}`, name: "HTTP test" } });
    createdAccountIds.push(account.id);
    const res = await createEndpoint(request("POST", `/api/v1/admin/licensing/accounts/${account.id}/webhook-endpoints`, token, { url: "http://hooks.example.com/x" }), params(account.id));
    assert.equal(res.status, 400);
  });
});
