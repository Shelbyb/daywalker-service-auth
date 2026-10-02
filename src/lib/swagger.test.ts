import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert";
import {
  getOpenApiServers,
  getUserOpenApiSpec,
  getAdminOpenApiSpec,
  userOpenApiSpec,
  adminOpenApiSpec,
} from "./swagger";

describe("OpenAPI / Swagger Servers Configuration", () => {
  const originalNodeEnv = process.env.NODE_ENV;
  const originalAppUrl = process.env.NEXT_PUBLIC_APP_URL;

  afterEach(() => {
    process.env.NODE_ENV = originalNodeEnv;
    if (originalAppUrl !== undefined) {
      process.env.NEXT_PUBLIC_APP_URL = originalAppUrl;
    } else {
      delete process.env.NEXT_PUBLIC_APP_URL;
    }
  });

  it("should return localhost:3000 server when running locally (development or test)", () => {
    process.env.NODE_ENV = "development";
    delete process.env.NEXT_PUBLIC_APP_URL;

    const servers = getOpenApiServers();
    assert.deepStrictEqual(servers, [
      {
        url: "http://localhost:3000",
        description: "Development Server",
      },
    ]);

    const userSpec = getUserOpenApiSpec();
    assert.strictEqual(userSpec.servers[0].url, "http://localhost:3000");

    const adminSpec = getAdminOpenApiSpec();
    assert.strictEqual(adminSpec.servers[0].url, "http://localhost:3000");

    assert.strictEqual(userOpenApiSpec.servers[0].url, "http://localhost:3000");
    assert.strictEqual(adminOpenApiSpec.servers[0].url, "http://localhost:3000");
  });

  it("should return https://auth.daywalker.dev server in production", () => {
    process.env.NODE_ENV = "production";
    delete process.env.NEXT_PUBLIC_APP_URL;

    const servers = getOpenApiServers();
    assert.deepStrictEqual(servers, [
      {
        url: "https://auth.daywalker.dev",
        description: "Production Server",
      },
    ]);

    const userSpec = getUserOpenApiSpec();
    assert.strictEqual(userSpec.servers[0].url, "https://auth.daywalker.dev");
    assert.strictEqual(userSpec.servers[0].description, "Production Server");

    const adminSpec = getAdminOpenApiSpec();
    assert.strictEqual(adminSpec.servers[0].url, "https://auth.daywalker.dev");
    assert.strictEqual(adminSpec.servers[0].description, "Production Server");

    assert.strictEqual(userOpenApiSpec.servers[0].url, "https://auth.daywalker.dev");
    assert.strictEqual(adminOpenApiSpec.servers[0].url, "https://auth.daywalker.dev");
  });

  it("should respect NEXT_PUBLIC_APP_URL in production if explicitly configured", () => {
    process.env.NODE_ENV = "production";
    process.env.NEXT_PUBLIC_APP_URL = "https://custom-auth.daywalker.dev/";

    const servers = getOpenApiServers();
    assert.deepStrictEqual(servers, [
      {
        url: "https://custom-auth.daywalker.dev",
        description: "Production Server",
      },
    ]);

    const userSpec = getUserOpenApiSpec();
    assert.strictEqual(userSpec.servers[0].url, "https://custom-auth.daywalker.dev");
  });
});
