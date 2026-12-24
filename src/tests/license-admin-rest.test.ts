import prisma from "../lib/prisma";
import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { setSecretsProvider, SECRET_NAMES } from "../lib/secrets";
import { MemorySecrets } from "../lib/secrets/memory";
import { createTestSession } from "./helpers";
import * as customer from "../app/api/v1/admin/licensing/licenses/[id]/customer/route";
import * as sessions from "../app/api/v1/admin/licensing/licenses/[id]/sessions/route";
import * as revocations from "../app/api/v1/admin/licensing/licenses/[id]/revocations/route";
import * as device from "../app/api/v1/admin/licensing/licenses/[id]/devices/[deviceId]/route";

const BASE = "https://platform.example.com";

function signingJwks() {
  const { privateKey } = crypto.generateKeyPairSync("ed25519");
  const jwk = privateKey.export({ format: "jwk" }) as Record<string, unknown>;
  return JSON.stringify([{ kid: "test-kid", status: "active", privateJwk: { kty: "OKP", crv: "Ed25519", x: jwk.x, d: jwk.d } }]);
}

function call(method: string, path: string, token: string, body?: unknown) {
  return new Request(`${BASE}${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, origin: BASE, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

/** Module exports as a loose record, so a test can check that a verb is absent. */
const exportsOf = (mod: object) => mod as Record<string, unknown>;

describe("license admin routes use the verb that matches the action", () => {
  it("each action is exported under its verb", () => {
    const c = exportsOf(customer), se = exportsOf(sessions), rv = exportsOf(revocations), dv = exportsOf(device);
    assert.equal(typeof c.PUT, "function", "customer email is set with PUT");
    assert.equal(c.POST, undefined, "no POST on customer");
    assert.equal(typeof se.DELETE, "function", "ending sessions is DELETE");
    assert.equal(se.POST, undefined, "no POST on sessions");
    assert.equal(typeof rv.POST, "function", "revoking creates a revocation");
    assert.equal(typeof dv.PATCH, "function", "device status is changed with PATCH");
    assert.equal(dv.POST, undefined, "no POST on device");
  });
});

describe("device status change", () => {
  let accountId = "";
  let licenseId = "";
  before(() => {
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
    if (licenseId) await prisma.license.deleteMany({ where: { id: licenseId } });
    if (accountId) {
      await prisma.licenseCustomer.deleteMany({ where: { accountId } });
      await prisma.licenseProduct.deleteMany({ where: { accountId } });
      await prisma.licenseAccount.deleteMany({ where: { id: accountId } });
    }
  });

  it("refuses any status other than deactivated", async () => {
    const { token } = await createTestSession("ADMIN");
    const deviceId = "dev_" + crypto.randomUUID();
    const patch = exportsOf(device).PATCH as (r: Request, c: { params: Promise<object> }) => Promise<Response>;
    const res = await patch(
      call("PATCH", `/api/v1/admin/licensing/licenses/lic_x/devices/${deviceId}`, token, { status: "active" }),
      { params: Promise.resolve({ id: "lic_x", deviceId }) }
    );
    assert.equal(res.status, 400);
  });
});
