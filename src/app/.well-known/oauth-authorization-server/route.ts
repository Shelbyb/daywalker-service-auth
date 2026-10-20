import { NextResponse } from "next/server";
import { AVAILABLE_SCOPES } from "@/lib/credential";
import { ACCESS_TTL_DEFAULT, ACCESS_TTL_MAX, REFRESH_TTL, TOKEN_ENDPOINT, TOKEN_ISSUER } from "@/lib/access-tokens";

/**
 * GET /.well-known/oauth-authorization-server — authorization server metadata (RFC 8414).
 *
 * Lets a standard OAuth client configure itself from the issuer alone instead of having the token,
 * introspection and JWKS URLs hard-coded. Everything here is derived from the real constants, so
 * the document cannot drift from the endpoints it describes.
 *
 * Note on scopes: `scope` at the token endpoint is a space-delimited list of *service slugs* the
 * client's credentials cover, which is per-client and not enumerable. `scopes_supported` therefore
 * lists the management API scopes; see the documentation link for the token endpoint's own rules.
 */
export async function GET() {
  return NextResponse.json(
    {
      issuer: TOKEN_ISSUER,
      token_endpoint: TOKEN_ENDPOINT,
      jwks_uri: `${TOKEN_ISSUER}/.well-known/jwks.json`,
      introspection_endpoint: `${TOKEN_ISSUER}/api/v1/oauth/introspect`,
      revocation_endpoint: `${TOKEN_ISSUER}/api/v1/oauth/revoke`,
      grant_types_supported: ["client_credentials", "refresh_token"],
      response_types_supported: [],
      token_endpoint_auth_methods_supported: ["private_key_jwt"],
      token_endpoint_auth_signing_alg_values_supported: ["EdDSA"],
      introspection_endpoint_auth_methods_supported: ["private_key_jwt"],
      revocation_endpoint_auth_methods_supported: ["private_key_jwt"],
      dpop_signing_alg_values_supported: ["EdDSA", "ES256"],
      scopes_supported: AVAILABLE_SCOPES.map((s) => s.scope),
      service_documentation: `${TOKEN_ISSUER}/docs`,
      op_policy_uri: `${TOKEN_ISSUER}/docs/client-credentials`,
      ui_locales_supported: ["en"],
      access_token_lifetime_seconds: ACCESS_TTL_DEFAULT,
      access_token_max_lifetime_seconds: ACCESS_TTL_MAX,
      refresh_token_lifetime_seconds: REFRESH_TTL,
    },
    { status: 200, headers: { "Cache-Control": "public, max-age=3600" } }
  );
}
