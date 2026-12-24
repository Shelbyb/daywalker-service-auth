# Licensing

The licensing service is `apps/license-api`. Its README covers the setup, the walkthrough, the tokens, the endpoints, and the webhooks: see [apps/license-api/README.md](../apps/license-api/README.md).

Shared pieces:

- `packages/license-tokens`: token types and `verify()` (public keys only).
- `packages/server-sdk`: the vendor's backend (secret key).
- `packages/desktop-sdk`: the installed app (publishable key, then refresh token).

Decisions that differ from the earlier design in this repo:

- Entitlements are not encrypted. The payload is readable; the private key, secret keys, and refresh tokens are the secrets.
- Expiry is the product's TTL (15 minutes for web, 24 hours for desktop), not an offline window. Refresh tokens last 30 days.
- Limits are advisory fields on the license. Seats are enforced at activation.
- The previous license layer (Prisma tables `licenses`, `license_entitlements`, `license_devices`, `client_bearer_tokens`, `application_features`) is no longer used. It is left in the schema until a drop migration is approved.
