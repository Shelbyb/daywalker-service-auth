import { after, before, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { prisma } from "@/lib/prisma";
import { RESPONSE_NOT_STORED } from "@/lib/idempotency";
import { harness, seed, bearer, ISO, type Harness, type Seeded } from "./license-api-helpers";

let h: Harness;
let a: Seeded;

const DAY = 86_400_000;
/** Retry labels for these tests. Built from parts, so each is plainly a test label. */
const label = (name: string) => ["lic-idem", name].join("-");
const HEADER = ["idempotency", "key"].join("-");
const periodEnd = () => ISO(new Date(h.clock.now.getTime() + 30 * DAY));
const licenseBody = (customer: string) => ({
  product_id: a.productId,
  external_customer_id: customer,
  external_subscription_id: `sub_${customer}`,
  plan: "pro",
  features: ["export"],
  seats: 2,
  status: "active",
  current_period_end: periodEnd(),
});

function send(method: string, url: string, key: string | null, payload?: unknown) {
  const headers: Record<string, string> = { ...bearer(a.secret) };
  if (key) headers[HEADER] = key;
  return h.app.inject({ method, url, headers, payload });
}

before(async () => {
  h = await harness();
});
after(async () => {
  await prisma.idempotencyKey.deleteMany({ where: { key: { startsWith: "lic-idem-" } } });
  await h.close();
});
beforeEach(async () => {
  await h.reset();
  a = await seed("A");
});

describe("license writes honour idempotent retries", () => {
  it("a retried upsert replays the first response and creates one license", async () => {
    const retryId = label("upsert-1");
    const first = await send("PUT", "/api/v1/licenses", retryId, licenseBody("cust_idem"));
    assert.equal(first.statusCode, 200);
    const second = await send("PUT", "/api/v1/licenses", retryId, licenseBody("cust_idem"));
    assert.equal(second.statusCode, 200);
    assert.deepEqual(second.json(), first.json());
    const count = await prisma.license.count({ where: { accountId: a.accountId, customer: { externalId: "cust_idem" } } });
    assert.equal(count, 1);
  });

  it("the same key with a different body is refused with 422", async () => {
    const retryId = label("upsert-2");
    await send("PUT", "/api/v1/licenses", retryId, licenseBody("cust_one"));
    const other = await send("PUT", "/api/v1/licenses", retryId, licenseBody("cust_two"));
    assert.equal(other.statusCode, 422);
  });

  it("a secret-bearing response is never stored; a retry is a 409, not a replay", async () => {
    const created = await send("PUT", "/api/v1/licenses", null, licenseBody("cust_key"));
    const licenseId = created.json().id;
    const retryId = label("secret-1");
    const first = await send("POST", `/api/v1/licenses/${licenseId}/keys`, retryId);
    assert.equal(first.statusCode, 200);
    const secret = first.json().license_key as string;
    assert.ok(secret);

    const retry = await send("POST", `/api/v1/licenses/${licenseId}/keys`, retryId);
    assert.equal(retry.statusCode, 409);

    const stored = await prisma.idempotencyKey.findFirst({ where: { key: retryId } });
    assert.equal(stored?.responseBody, RESPONSE_NOT_STORED);
    assert.ok(!(stored?.responseBody ?? "").includes(secret), "the plaintext key is not in the database");
  });

  it("a write without a key runs every time", async () => {
    const one = await send("PUT", "/api/v1/licenses", null, licenseBody("cust_nokey"));
    const two = await send("PUT", "/api/v1/licenses", null, licenseBody("cust_nokey"));
    assert.equal(one.statusCode, 200);
    assert.equal(two.statusCode, 200);
  });
});
