import { describe, it, afterEach } from "node:test";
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
  const originalAppEnv = process.env.APP_ENV;
  const originalAppUrl = process.env.NEXT_PUBLIC_APP_URL;
  const originalSwaggerUrl = process.env.SWAGGER_SERVER_URL;

  afterEach(() => {
    (process.env as Record<string, string | undefined>).NODE_ENV = originalNodeEnv;
    if (originalAppEnv !== undefined) {
      process.env.APP_ENV = originalAppEnv;
    } else {
      delete process.env.APP_ENV;
    }
    if (originalAppUrl !== undefined) {
      process.env.NEXT_PUBLIC_APP_URL = originalAppUrl;
    } else {
      delete process.env.NEXT_PUBLIC_APP_URL;
    }
    if (originalSwaggerUrl !== undefined) {
      process.env.SWAGGER_SERVER_URL = originalSwaggerUrl;
    } else {
      delete process.env.SWAGGER_SERVER_URL;
    }
  });

  it("should return localhost:3000 server by default when APP_ENV is unset (defaults to local)", () => {
    delete process.env.APP_ENV;
    delete process.env.NEXT_PUBLIC_APP_URL;
    delete process.env.SWAGGER_SERVER_URL;

    const servers = getOpenApiServers();
    assert.deepStrictEqual(servers, [
      {
        url: "http://localhost:3000",
        description: "Local Server",
      },
    ]);

    const userSpec = getUserOpenApiSpec();
    assert.strictEqual(userSpec.servers[0].url, "http://localhost:3000");

    const adminSpec = getAdminOpenApiSpec();
    assert.strictEqual(adminSpec.servers[0].url, "http://localhost:3000");

    assert.strictEqual(userOpenApiSpec.servers[0].url, "http://localhost:3000");
    assert.strictEqual(adminOpenApiSpec.servers[0].url, "http://localhost:3000");
  });

  it("should return localhost:3000 server when APP_ENV=local", () => {
    process.env.APP_ENV = "local";
    delete process.env.NEXT_PUBLIC_APP_URL;
    delete process.env.SWAGGER_SERVER_URL;

    const servers = getOpenApiServers();
    assert.deepStrictEqual(servers, [
      {
        url: "http://localhost:3000",
        description: "Local Server",
      },
    ]);
  });

  it("should return https://auth.daywalker.dev server when APP_ENV=production", () => {
    process.env.APP_ENV = "production";
    delete process.env.NEXT_PUBLIC_APP_URL;
    delete process.env.SWAGGER_SERVER_URL;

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

  it("should respect NEXT_PUBLIC_APP_URL when APP_ENV=production if explicitly configured", () => {
    process.env.APP_ENV = "production";
    process.env.NEXT_PUBLIC_APP_URL = "https://custom-auth.daywalker.dev/";
    delete process.env.SWAGGER_SERVER_URL;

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

  it("should respect SWAGGER_SERVER_URL override when specified", () => {
    process.env.APP_ENV = "production";
    process.env.SWAGGER_SERVER_URL = "https://custom-swagger-api.daywalker.dev/";

    const servers = getOpenApiServers();
    assert.deepStrictEqual(servers, [
      {
        url: "https://custom-swagger-api.daywalker.dev",
        description: "Production Server",
      },
    ]);
  });
});

describe("OpenAPI Specification Structure & Schema Validity", () => {
  const allowedHttpMethods = new Set(["get", "post", "put", "patch", "delete", "options", "head", "trace"]);

  function validateSpec(spec: any, specName: string) {
    assert.strictEqual(spec.openapi, "3.0.3", `${specName} openapi version must be 3.0.3`);
    assert(spec.info && typeof spec.info.title === "string", `${specName} must have info.title`);
    assert(typeof spec.info.version === "string", `${specName} must have info.version`);
    assert(Array.isArray(spec.servers) && spec.servers.length > 0, `${specName} must have servers array`);
    assert(spec.components && spec.components.schemas, `${specName} must have components.schemas`);
    assert(spec.components.securitySchemes, `${specName} must have components.securitySchemes`);
    assert(spec.paths && typeof spec.paths === "object", `${specName} must have paths`);

    const schemaKeys = Object.keys(spec.components.schemas);
    assert(schemaKeys.length > 0, `${specName} should have schemas defined`);

    // Verify all $ref pointers in the entire spec resolve to defined components
    const jsonStr = JSON.stringify(spec);
    const refMatches = jsonStr.matchAll(/"\$ref"\s*:\s*"#\/components\/schemas\/([^"]+)"/g);
    for (const match of refMatches) {
      const referencedSchema = match[1];
      assert(
        spec.components.schemas[referencedSchema] !== undefined,
        `${specName} referenced schema '#/components/schemas/${referencedSchema}' does not exist in components.schemas`
      );
    }

    // Verify each path and operation
    for (const [pathKey, pathItem] of Object.entries<any>(spec.paths)) {
      assert(pathKey.startsWith("/"), `${specName} path ${pathKey} must start with /`);

      for (const [method, operation] of Object.entries<any>(pathItem)) {
        if (method === "parameters" || method === "summary" || method === "description") continue;

        assert(
          allowedHttpMethods.has(method.toLowerCase()),
          `${specName} path ${pathKey} has invalid HTTP method ${method}`
        );

        assert(
          operation.responses && typeof operation.responses === "object",
          `${specName} operation ${method.toUpperCase()} ${pathKey} must have responses`
        );

        const statusCodes = Object.keys(operation.responses);
        assert(
          statusCodes.length > 0,
          `${specName} operation ${method.toUpperCase()} ${pathKey} must define at least one response`
        );

        if (operation.parameters) {
          assert(
            Array.isArray(operation.parameters),
            `${specName} parameters in ${method.toUpperCase()} ${pathKey} must be an array`
          );
          for (const param of operation.parameters) {
            assert(param.name, `${specName} parameter missing name in ${method.toUpperCase()} ${pathKey}`);
            assert(param.in, `${specName} parameter ${param.name} missing 'in' in ${method.toUpperCase()} ${pathKey}`);
            if (param.in === "path") {
              assert.strictEqual(
                param.required,
                true,
                `${specName} path parameter ${param.name} in ${method.toUpperCase()} ${pathKey} must have required: true`
              );
            }
          }
        }
      }
    }
  }

  it("should have a valid, well-formed user OpenAPI specification", () => {
    const spec = getUserOpenApiSpec();
    validateSpec(spec, "userOpenApiSpec");
    // Verify user spec includes core developer endpoints
    assert(spec.paths["/api/v1/tokens/validate"], "user spec must include /api/v1/tokens/validate");
    assert.deepStrictEqual(spec.paths["/api/v1/tokens/validate"].post.security, [], "token validation must be publicly callable without mandatory auth");
    assert(spec.paths["/api/v1/tokens"], "user spec must include /api/v1/tokens");
    assert(spec.paths["/api/v1/tokens/logs"], "user spec must include /api/v1/tokens/logs");
    assert(spec.paths["/api/v1/tokens/{id}/logs"], "user spec must include /api/v1/tokens/{id}/logs");
    assert(spec.paths["/api/v1/services"], "user spec must include /api/v1/services");
    assert(spec.paths["/api/v1/keys/register"], "user spec must include /api/v1/keys/register");
    assert(spec.paths["/api/v1/oauth/token"], "user spec must include /api/v1/oauth/token");
    assert(spec.paths["/api/v1/oauth/introspect"], "user spec must include /api/v1/oauth/introspect");
    assert(spec.paths["/api/v1/oauth/revoke"], "user spec must include /api/v1/oauth/revoke");
    assert(spec.paths["/.well-known/jwks.json"], "user spec must include /.well-known/jwks.json");
    assert(
      spec.paths["/.well-known/oauth-authorization-server"],
      "user spec must include /.well-known/oauth-authorization-server"
    );
    assert(spec.paths["/api/health"], "user spec must include /api/health");
    assert(spec.paths["/api/v1/auth/password/forgot"], "user spec must include /api/v1/auth/password/forgot");
    assert(spec.paths["/api/v1/auth/password/reset"], "user spec must include /api/v1/auth/password/reset");
    assert(spec.paths["/api/v1/auth/login/mfa"], "user spec must include /api/v1/auth/login/mfa");
    assert(spec.paths["/api/v1/auth/login/mfa/sms"], "user spec must include /api/v1/auth/login/mfa/sms");
    assert(spec.paths["/api/v1/auth/logout"], "user spec must include /api/v1/auth/logout");
    assert(spec.paths["/api/v1/auth/password"], "user spec must include /api/v1/auth/password");
    assert(spec.paths["/api/v1/auth/verify-email/resend"], "user spec must include /api/v1/auth/verify-email/resend");
    assert(spec.paths["/api/v1/entitlements"], "user spec must include /api/v1/entitlements");
  });

  it("should have a valid, well-formed admin OpenAPI specification", () => {
    const spec = getAdminOpenApiSpec();
    validateSpec(spec, "adminOpenApiSpec");
    // Verify admin spec includes admin-only endpoints
    assert(spec.paths["/api/v1/admin/users"], "admin spec must include /api/v1/admin/users");
    assert(spec.paths["/api/v1/admin/credentials"], "admin spec must include /api/v1/admin/credentials");
    assert(spec.paths["/api/v1/admin/analytics/overview"], "admin spec must include /api/v1/admin/analytics/overview");
    assert(spec.paths["/api/v1/admin/audit"], "admin spec must include /api/v1/admin/audit");
    assert(spec.paths["/api/v1/admin/status"], "admin spec must include /api/v1/admin/status");
    assert(spec.paths["/api/v1/admin/settings"], "admin spec must include /api/v1/admin/settings");
    assert(spec.paths["/api/v1/webhooks/stripe"], "admin spec must include /api/v1/webhooks/stripe");
    assert(spec.paths["/api/v1/entitlements"], "admin spec must include /api/v1/entitlements");
    assert(spec.paths["/api/v1/entitlements"].post, "admin spec must include POST /api/v1/entitlements");
    assert(spec.paths["/api/v1/entitlements"].delete, "admin spec must include DELETE /api/v1/entitlements");
  });
});
