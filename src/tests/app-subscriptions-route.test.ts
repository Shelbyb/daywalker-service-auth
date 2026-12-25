import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import { GET } from "@/app/api/v1/apps/[uuid]/subscriptions/route";
import prisma from "@/lib/prisma";

describe("GET /api/v1/apps/:uuid/subscriptions", () => {
  after(async () => {
    await prisma.$disconnect();
  });

  it("refuses a request with no session, before any data is read", async () => {
    const res = await GET(new Request("https://example.test/api/v1/apps/x/subscriptions"), {
      params: Promise.resolve({ uuid: "00000000-0000-0000-0000-000000000000" }),
    });
    assert.equal(res.status, 401);
  });
});
