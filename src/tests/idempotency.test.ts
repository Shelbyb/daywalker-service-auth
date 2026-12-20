import { describe, it, before } from "node:test";
import assert from "node:assert";
import prisma from "@/lib/prisma";
import { withIdempotency } from "@/lib/idempotency";
import { createTestSession } from "./helpers";
import { POST as createAppRoute } from "@/app/api/v1/applications/route";

const URL_APPS = "https://auth.daywalker.dev/api/v1/applications";

const create = (token: string, name: string, key?: string) =>
  createAppRoute(
    new Request(URL_APPS, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Forwarded-For": "203.0.113.50",
        Authorization: `Bearer ${token}`,
        ...(key ? { "Idempotency-Key": key } : {}),
      },
      body: JSON.stringify({ name }),
    })
  );

describe("Idempotency-Key on create requests", () => {
  let owner: Awaited<ReturnType<typeof createTestSession>>;

  before(async () => {
    owner = await createTestSession("USER", "idem");
  });

  it("replays the same response for a retried request, and creates the row once", async () => {
    const key = `key-${Date.now()}-a`;
    const name = `Retry App ${key}`;
    const first = await create(owner.token, name, key);
    const second = await create(owner.token, name, key);
    assert.strictEqual(first.status, 201);
    assert.strictEqual(second.status, 201);
    assert.strictEqual(second.headers.get("Idempotent-Replayed"), "true");
    const a = await first.json();
    const b = await second.json();
    assert.strictEqual(b.application.id, a.application.id, "same application id on retry");
    const rows = await prisma.application.findMany({ where: { ownerId: owner.user.id, name } });
    assert.strictEqual(rows.length, 1, "retry must not create a second application");
  });

  it("refuses a reused key for a different request with 422", async () => {
    const key = `key-${Date.now()}-b`;
    await create(owner.token, `Original ${key}`, key);
    const conflicting = await create(owner.token, `Different ${key}`, key);
    assert.strictEqual(conflicting.status, 422);
    const rows = await prisma.application.findMany({ where: { ownerId: owner.user.id, name: `Different ${key}` } });
    assert.strictEqual(rows.length, 0, "the conflicting request must not run");
  });

  it("creates separate resources when no key is sent", async () => {
    const name = `NoKey ${Date.now()}`;
    await create(owner.token, name);
    await create(owner.token, name);
    const rows = await prisma.application.findMany({ where: { ownerId: owner.user.id, name } });
    assert.strictEqual(rows.length, 2, "without a key, each request is a new create");
  });

  it("runs the handler once for concurrent requests with the same key", async () => {
    let runs = 0;
    const handler = withIdempotency(async () => {
      runs++;
      await new Promise((r) => setTimeout(r, 50));
      return new Response(JSON.stringify({ ok: true }), { status: 201, headers: { "Content-Type": "application/json" } });
    });
    const key = `key-${Date.now()}-c`;
    const req = () =>
      new Request("https://auth.daywalker.dev/api/v1/example", {
        method: "POST",
        headers: { "Idempotency-Key": key, Authorization: "Bearer concurrent-test", "Content-Type": "application/json" },
        body: JSON.stringify({ n: 1 }),
      });
    const results = await Promise.all([handler(req()), handler(req())]);
    assert.strictEqual(runs, 1, "the handler must run once");
    const statuses = results.map((r) => r.status).sort();
    assert.ok(statuses.includes(201), "one request gets the real response");
    assert.ok(statuses.every((s) => s === 201 || s === 409), "the other is replayed or reports in-progress");
  });

  it("releases the key when the handler fails with a server error, so a retry can succeed", async () => {
    let attempts = 0;
    const handler = withIdempotency(async () => {
      attempts++;
      if (attempts === 1) return new Response("boom", { status: 500 });
      return new Response(JSON.stringify({ ok: true }), { status: 201, headers: { "Content-Type": "application/json" } });
    });
    const key = `key-${Date.now()}-d`;
    const req = () =>
      new Request("https://auth.daywalker.dev/api/v1/example", {
        method: "POST",
        headers: { "Idempotency-Key": key, Authorization: "Bearer release-test", "Content-Type": "application/json" },
        body: "{}",
      });
    assert.strictEqual((await handler(req())).status, 500);
    assert.strictEqual((await handler(req())).status, 201, "the retry runs and succeeds");
  });
});
