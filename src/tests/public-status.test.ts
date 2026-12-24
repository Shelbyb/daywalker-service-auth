import { describe, it } from "node:test";
import assert from "node:assert";
import { getAppEnv } from "@/lib/env";
import { GET as healthRoute } from "@/app/api/health/route";
import { GET as statusRoute } from "@/app/api/v1/status/route";
import { userOpenApiSpec } from "@/lib/swagger";

const COARSE = ["operational", "degraded", "down"];
const PUBLIC_COMPONENTS = ["API", "Database", "Cache", "Email", "Billing"];

/** Anything that would tell an attacker where or what the infrastructure is. */
const LEAKS = [
  /postgres(ql)?:\/\//i,
  /redis:\/\/|rediss:\/\//i,
  /\blocalhost\b/i,
  /\b\d{1,3}(\.\d{1,3}){3}\b/,
  /\bsk_(test|live)_/i,
  /\bwhsec_/i,
  /password|secret|credential/i,
  /ECONNREFUSED|ETIMEDOUT|getaddrinfo/i,
];

describe("health probe and public status", () => {
  it("reports which build is live, and never caches", async () => {
    const res = await healthRoute();
    assert.ok([200, 503].includes(res.status));
    assert.strictEqual(res.headers.get("cache-control"), "no-store");

    const body = await res.json();
    assert.strictEqual(typeof body.database, "boolean");
    assert.strictEqual(typeof body.valkey, "boolean");
    assert.strictEqual(typeof body.version, "string");
    assert.strictEqual(typeof body.commit, "string");
    assert.strictEqual(body.environment, getAppEnv());
    assert.strictEqual(typeof body.uptime, "number");
    assert.ok(body.uptime >= 0);
    assert.strictEqual(body.status, body.database ? "ok" : "degraded");
  });

  it("serves coarse states only, for anyone, without authentication", async () => {
    const res = await statusRoute();
    assert.strictEqual(res.status, 200);
    assert.match(res.headers.get("cache-control") ?? "", /max-age=/);

    const body = await res.json();
    assert.ok(COARSE.includes(body.status), body.status);
    assert.ok(Array.isArray(body.components) && body.components.length > 0);
    assert.ok(!Number.isNaN(Date.parse(body.updatedAt)));

    for (const component of body.components) {
      assert.deepStrictEqual(Object.keys(component).sort(), ["name", "state"]);
      assert.ok(PUBLIC_COMPONENTS.includes(component.name), component.name);
      assert.ok(COARSE.includes(component.state), component.state);
    }
    // level is the numeric form of status, for colour rules in badges.
    const levels: Record<string, number> = { operational: 1, degraded: 2, down: 3 };
    assert.strictEqual(body.level, levels[body.status]);
    // The API answered, so it must say so.
    assert.ok(body.components.some((c: { name: string }) => c.name === "API"));
  });

  it("overall status is the worst of its components", async () => {
    const body = await (await statusRoute()).json();
    const severity: Record<string, number> = { operational: 1, degraded: 2, down: 3 };
    const expected = body.components.reduce(
      (worst: string, c: { state: string }) => (severity[c.state] > severity[worst] ? c.state : worst),
      "operational"
    );
    assert.strictEqual(body.status, expected);
  });

  it("discloses no infrastructure detail", async () => {
    const payload = await (await statusRoute()).text();
    for (const pattern of LEAKS) {
      assert.ok(!pattern.test(payload), `public status leaked ${pattern}: ${payload}`);
    }
    // Admin-only fields of the underlying report must not survive the projection.
    for (const field of ["message", "details", "latencyMs", "checkedAt", "integrations", "cached"]) {
      assert.ok(!payload.includes(`"${field}"`), `public status must not expose ${field}`);
    }
  });

  it("is documented in the OpenAPI spec", () => {
    assert.ok(userOpenApiSpec.paths["/api/v1/status"], "spec must document /api/v1/status");
    const health = userOpenApiSpec.components.schemas.HealthResponse.properties;
    for (const field of ["version", "commit", "environment", "uptime"]) {
      assert.ok(field in health, `HealthResponse schema must document ${field}`);
    }
  });
});
