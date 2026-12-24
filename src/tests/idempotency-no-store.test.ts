import { after, describe, it } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { prisma } from "@/lib/prisma";
import { RESPONSE_NOT_STORED, withIdempotency } from "@/lib/idempotency";

/** The platform's credential and API-key routes use storeBody: false. Their one-time secret must never be stored. */
describe("withIdempotency with storeBody: false", () => {
  const scope = `test-${crypto.randomUUID()}`;
  after(async () => {
    await prisma.idempotencyKey.deleteMany({ where: { scope } });
  });

  it("the secret is returned once, never stored, and a retry gets a 409", async () => {
    const secret = `client_${crypto.randomBytes(16).toString("hex")}`;
    const handler = withIdempotency(async () => new Response(JSON.stringify({ secret }), { status: 201 }), { storeBody: false });
    const label = ["idem", "no", "store", crypto.randomUUID()].join("-");
    const make = () =>
      new Request("https://auth.example.test/api/v1/applications/app_1/credentials", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${scope}`, "idempotency-key": label },
        body: "{}",
      });

    const first = await handler(make());
    assert.equal(first.status, 201);
    assert.ok(((await first.json()) as { secret: string }).secret === secret);

    const retry = await handler(make());
    assert.equal(retry.status, 409);

    const row = await prisma.idempotencyKey.findFirst({ where: { key: label } });
    assert.ok(row, "the key is recorded");
    assert.equal(row.responseBody, RESPONSE_NOT_STORED);
    assert.ok(!(row.responseBody ?? "").includes(secret), "the secret is not in the database");
    await prisma.idempotencyKey.deleteMany({ where: { key: label } });
    await prisma.idempotencyKey.deleteMany({ where: { scope } });
  });
});
