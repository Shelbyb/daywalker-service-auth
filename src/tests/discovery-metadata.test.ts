import { describe, it } from "node:test";
import assert from "node:assert";
import { TOKEN_ENDPOINT, TOKEN_ISSUER } from "@/lib/access-tokens";
import { AVAILABLE_SCOPES } from "@/lib/credential";
import { GET as metadataRoute } from "@/app/.well-known/oauth-authorization-server/route";
import { GET as jwksRoute } from "@/app/.well-known/jwks.json/route";
import { userOpenApiSpec } from "@/lib/swagger";

describe("authorization server metadata (RFC 8414)", () => {
  const load = async () => {
    const res = await metadataRoute();
    assert.strictEqual(res.status, 200);
    return res.json();
  };

  it("describes the real endpoints", async () => {
    const doc = await load();
    assert.strictEqual(doc.issuer, TOKEN_ISSUER);
    assert.strictEqual(doc.token_endpoint, TOKEN_ENDPOINT);
    assert.strictEqual(doc.jwks_uri, `${TOKEN_ISSUER}/.well-known/jwks.json`);
    assert.strictEqual(doc.introspection_endpoint, `${TOKEN_ISSUER}/api/v1/oauth/introspect`);
    assert.strictEqual(doc.revocation_endpoint, `${TOKEN_ISSUER}/api/v1/oauth/revoke`);
    assert.strictEqual(doc.service_documentation, `${TOKEN_ISSUER}/docs`);
  });

  it("advertises only the grants and algorithms the service really supports", async () => {
    const doc = await load();
    assert.deepStrictEqual(doc.grant_types_supported, ["client_credentials", "refresh_token"]);
    assert.deepStrictEqual(doc.dpop_signing_alg_values_supported, ["EdDSA", "ES256"]);
    assert.deepStrictEqual(
      doc.scopes_supported,
      AVAILABLE_SCOPES.map((s) => s.scope)
    );
  });

  it("points at a JWKS that actually resolves", async () => {
    const doc = await load();
    const { keys } = await (await jwksRoute()).json();
    assert.ok(Array.isArray(keys) && keys.length > 0);
    assert.strictEqual(keys[0].alg, "EdDSA");
    assert.ok(new URL(doc.jwks_uri).pathname === "/.well-known/jwks.json");
  });

  it("is cacheable and documented in the OpenAPI spec alongside the new OAuth endpoints", async () => {
    const res = await metadataRoute();
    assert.match(res.headers.get("cache-control") ?? "", /max-age=/);
    for (const path of [
      "/.well-known/oauth-authorization-server",
      "/api/v1/oauth/introspect",
      "/api/v1/oauth/revoke",
    ]) {
      assert.ok(userOpenApiSpec.paths[path as keyof typeof userOpenApiSpec.paths], `spec must document ${path}`);
    }
  });
});
