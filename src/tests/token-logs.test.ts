import test from "node:test";
import assert from "node:assert/strict";
import { dataStore } from "../lib/data-store";
import { prisma, prismaReadOnly } from "../lib/prisma";

test("Token Error & Request Logging Telemetry", async (t) => {
  // Setup test service and token
  const testService = await dataStore.createService({
    name: "Telemetry Test Service",
    slug: `telemetry-test-${Date.now()}`,
  });

  const testUser = await dataStore.createUser({
    email: `telemetry-user-${Date.now()}@example.com`,
    password: "Password123!",
    name: "Telemetry User",
    role: "DEVELOPER",
  });

  const token1 = await dataStore.createToken({
    name: "App Token A",
    keyPrefix: "dw_live_a",
    tokenHash: `hash_a_${Date.now()}`,
    userId: testUser.id,
    serviceId: testService.id,
    allowedOrigins: ["https://allowed.app.com"],
  });

  const token2 = await dataStore.createToken({
    name: "App Token B",
    keyPrefix: "dw_live_b",
    tokenHash: `hash_b_${Date.now()}`,
    userId: testUser.id,
    serviceId: testService.id,
    allowedOrigins: ["https://api.internal.com"],
  });

  // 1. Success log
  await dataStore.recordTokenUsage(
    token1.id,
    testService.id,
    200,
    "1.2.3.4",
    "Mozilla/5.0",
    "https://allowed.app.com",
    "https://allowed.app.com/dashboard",
    null,
    null
  );

  // 2. Domain Mismatch 403 error
  await dataStore.recordTokenUsage(
    token1.id,
    testService.id,
    403,
    "5.6.7.8",
    "curl/8.1.0",
    "https://attacker.com",
    null,
    "DOMAIN_MISMATCH",
    "Caller 'https://attacker.com' is not on allowlist"
  );

  // 3. Rate Limited 429 error on token 2
  await dataStore.recordTokenUsage(
    token2.id,
    testService.id,
    429,
    "9.10.11.12",
    "Go-http-client/1.1",
    "https://api.internal.com",
    null,
    "RATE_LIMITED",
    "Rate limit of 60 req/min exceeded for service"
  );

  // 4. Inactive Service 403 error on token 2
  await dataStore.recordTokenUsage(
    token2.id,
    testService.id,
    403,
    "9.10.11.12",
    "Go-http-client/1.1",
    "https://api.internal.com",
    null,
    "SERVICE_INACTIVE",
    "Service is currently inactive"
  );

  await t.test("filters token logs by tokenId", async () => {
    const resA = await dataStore.getTokenUsageLogs({
      tokenId: token1.id,
    });
    assert.ok(resA.logs.length >= 2, "Expected at least 2 logs for token 1");
    assert.ok(resA.logs.every((l) => l.tokenId === token1.id));

    const resB = await dataStore.getTokenUsageLogs({
      tokenId: token2.id,
    });
    assert.ok(resB.logs.length >= 2, "Expected at least 2 logs for token 2");
    assert.ok(resB.logs.every((l) => l.tokenId === token2.id));
  });

  await t.test("filters token logs by origin", async () => {
    const res = await dataStore.getTokenUsageLogs({
      origin: "attacker.com",
    });
    assert.ok(res.logs.length >= 1, "Expected at least 1 log for attacker.com");
    assert.ok(res.logs.every((l) => l.origin?.includes("attacker.com")));
    assert.equal(res.logs[0].errorCode, "DOMAIN_MISMATCH");
    assert.equal(res.logs[0].statusCode, 403);
  });

  await t.test("filters token logs by status: errors vs rate_limited vs success", async () => {
    // Errors
    const errorLogs = await dataStore.getTokenUsageLogs({
      tokenId: token1.id,
      statusCode: "errors",
    });
    assert.ok(errorLogs.logs.every((l) => l.statusCode >= 400));
    assert.ok(errorLogs.logs.some((l) => l.errorCode === "DOMAIN_MISMATCH"));

    // Rate Limited
    const throttledLogs = await dataStore.getTokenUsageLogs({
      tokenId: token2.id,
      statusCode: "rate_limited",
    });
    assert.ok(throttledLogs.logs.every((l) => l.statusCode === 429));
    assert.equal(throttledLogs.logs[0].errorCode, "RATE_LIMITED");

    // Success
    const successLogs = await dataStore.getTokenUsageLogs({
      tokenId: token1.id,
      statusCode: "success",
    });
    assert.ok(successLogs.logs.every((l) => l.statusCode >= 200 && l.statusCode < 300));
  });

  await t.test("supports text search across error messages and origins", async () => {
    const searchRes = await dataStore.getTokenUsageLogs({
      search: "exceeded for service",
    });
    assert.ok(searchRes.logs.length >= 1);
    assert.ok(searchRes.logs[0].errorMessage?.includes("exceeded for service"));
  });

  await t.test("exports prismaReadOnly and handles reads cleanly", async () => {
    assert.ok(prismaReadOnly, "prismaReadOnly must be defined");
    assert.ok(prisma, "prisma must be defined");
  });
});
