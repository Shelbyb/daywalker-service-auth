import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import { PATCH as patchMe } from "@/app/api/v1/auth/me/route";
import { POST as changePassword } from "@/app/api/v1/auth/password/route";
import prisma from "@/lib/prisma";
import { valkey } from "@/lib/valkey";
import { createTestSession } from "@/tests/helpers";

function json(url: string, method: string, body: unknown, token?: string) {
  return new Request(url, {
    method,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
}

describe("PATCH /api/v1/auth/me (profile name)", () => {
  after(async () => {
    valkey.disconnect();
    await prisma.$disconnect();
  });

  it("refuses an unauthenticated request", async () => {
    const res = await patchMe(json("https://example.test/api/v1/auth/me", "PATCH", { name: "A" }));
    assert.equal(res.status, 401);
  });

  it("rejects a name that is not a string", async () => {
    const { token } = await createTestSession("USER", "profile_type");
    const res = await patchMe(json("https://example.test/api/v1/auth/me", "PATCH", { name: 42 }, token));
    assert.equal(res.status, 400);
  });

  it("rejects a name longer than 100 characters", async () => {
    const { token } = await createTestSession("USER", "profile_long");
    const res = await patchMe(json("https://example.test/api/v1/auth/me", "PATCH", { name: "x".repeat(101) }, token));
    assert.equal(res.status, 400);
  });

  it("trims and collapses spaces, then stores the name", async () => {
    const { user, token } = await createTestSession("USER", "profile_ok");
    const res = await patchMe(json("https://example.test/api/v1/auth/me", "PATCH", { name: "  Ada   Lovelace " }, token));
    assert.equal(res.status, 200);
    const saved = await prisma.user.findUnique({ where: { id: user.id }, select: { name: true } });
    assert.equal(saved?.name, "Ada Lovelace");
  });
});

describe("POST /api/v1/auth/password (buyer password change)", () => {
  // The password route rate-limits through Valkey. Close it so the test process can exit.
  after(() => {
    valkey.disconnect();
  });

  it("refuses an unauthenticated request", async () => {
    const res = await changePassword(json("https://example.test/api/v1/auth/password", "POST", { currentPassword: "a", newPassword: "b" }));
    assert.equal(res.status, 401);
  });

  it("requires the current password", async () => {
    const { token } = await createTestSession("USER", "pw_missing");
    const res = await changePassword(
      json("https://example.test/api/v1/auth/password", "POST", { newPassword: "a-long-enough-password" }, token)
    );
    assert.equal(res.status, 400);
  });

  it("rejects a new password that fails the strength rules", async () => {
    const { token } = await createTestSession("USER", "pw_weak");
    const res = await changePassword(
      json("https://example.test/api/v1/auth/password", "POST", { currentPassword: "whatever", newPassword: "short" }, token)
    );
    assert.equal(res.status, 400);
  });
});
