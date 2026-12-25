import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import { POST } from "@/app/api/v1/apps/[uuid]/checkout/route";
import prisma from "@/lib/prisma";
import { valkey } from "@/lib/valkey";
import { createTestSession } from "@/tests/helpers";

const UUID = "00000000-0000-0000-0000-000000000000";

function post(body: unknown, token?: string) {
  return POST(
    new Request(`https://example.test/api/v1/apps/${UUID}/checkout`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ uuid: UUID }) }
  );
}

describe("POST /api/v1/apps/:uuid/checkout (validation)", () => {
  after(async () => {
    valkey.disconnect();
    await prisma.$disconnect();
  });

  it("refuses an unauthenticated checkout", async () => {
    const res = await post({ planId: "p", interval: "month" });
    assert.equal(res.status, 401);
  });

  it("requires a valid billing interval", async () => {
    const { token } = await createTestSession("USER", "checkout_interval");
    const res = await post({ planId: "p", interval: "week" }, token);
    assert.equal(res.status, 400);
  });

  it("requires a plan id", async () => {
    const { token } = await createTestSession("USER", "checkout_plan");
    const res = await post({ interval: "year" }, token);
    assert.equal(res.status, 400);
  });

  it("returns 404 for an application that does not exist", async () => {
    const { token } = await createTestSession("USER", "checkout_missing");
    const res = await post({ planId: "p", interval: "month" }, token);
    assert.equal(res.status, 404);
  });
});
