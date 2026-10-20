import { md, type DocPage } from "../types";

export const concepts: DocPage = {
  slug: "concepts",
  title: "Key concepts",
  description: "Plain-English explanations of DPoP, request signing, JWTs and the other building blocks.",
  group: "Getting started",
  body: md(`
# The short version

You don't need to understand any of this to use Daywalker: the [SDK](https://www.npmjs.com/package/@shelbyb/daywalker-sdk) does it for you. This page explains **what each piece is** and **why it exists**. Each term has a one-line basics answer, then a short note for senior and staff engineers.

# API key

**Basics:** a secret password for your service, sent when it asks for a token. Keep it on the server only.

**Deeper:** it is only used for the client credentials grant. After that, short-lived access tokens do the work, so a leaked API key is much less useful on its own.

# User token (¦srv_live_…¦)

**Basics:** the token your user's app gives you. You ask Daywalker "is this one valid?"

**Deeper:** an opaque, revocable, per-service token checked server side on every call, so revocation takes effect immediately. It can cover several services and be limited to allowed origins.

# Access token (JWT)

**Basics:** a short-lived pass your service gets after proving who it is. It expires, then you refresh it.

**Deeper:** a signed JWT (¦typ: at+jwt¦, EdDSA) with ¦aud¦, ¦services¦ and ¦service_limits¦ claims. Anyone can verify it offline against the [JWKS](/.well-known/jwks.json). Always allow-list the algorithm and check ¦aud¦ and ¦typ¦.

# Client credentials

**Basics:** how a service (not a person) logs in: API key in, access token out.

**Deeper:** the OAuth 2.0 machine-to-machine grant. See [Client credentials](/docs/client-credentials).

# DPoP (RFC 9449)

**Basics:** a stolen access token is useless without a secret key that never leaves your server. Each request carries a small one-time proof made with that key.

**Deeper:** Demonstrating Proof of Possession binds the token to a public key (¦cnf.jkt¦). The proof JWT covers the method (¦htm¦), URL (¦htu¦), time (¦iat¦), a unique ¦jti¦ to stop replay and, for resource calls, ¦ath¦ (a hash of the token). It turns bearer tokens into sender-constrained ones. Proofs last 60 seconds and are single use.

# Request signing (RFC 9421 and RFC 9530)

**Basics:** your server signs each request with a private key, like a signature on a letter. Daywalker checks it against the public key you registered, which proves the call comes from your domain and wasn't changed on the way.

**Deeper:** an Ed25519 HTTP message signature over ¦@method¦, ¦@path¦, ¦@authority¦ and ¦content-digest¦, with ¦created¦, ¦keyid¦ and a nonce. The body hash (¦Content-Digest: sha-256¦, RFC 9530) means tampering or replay is detected. It is the control behind caller allowlists. See [Request signing](/docs/request-signing).

# Ed25519 and EdDSA

**Basics:** the type of key pair used for signatures. Small, fast and hard to misuse.

**Deeper:** the Edwards-curve signature scheme used for HTTP signatures, DPoP proofs and Daywalker's JWTs. Deterministic signatures avoid the nonce-reuse risk of ECDSA. DPoP also accepts ES256.

# JWKS

**Basics:** a public list of Daywalker's signing keys, so you can check its tokens yourself.

**Deeper:** served at [/.well-known/jwks.json](/.well-known/jwks.json). Cache it, and refetch on an unknown ¦kid¦ to survive key rotation.

# Hashing and digests (SHA-256)

**Basics:** a fingerprint of some data. If the data changes, the fingerprint changes.

**Deeper:** used for ¦Content-Digest¦ (body integrity) and the DPoP ¦ath¦ claim.

# Encryption of config bundles (AES-256-GCM)

**Basics:** a service's configuration is delivered locked, and only your service's license key can open it.

**Deeper:** sealed bundles use AES-256-GCM, an authenticated cipher: a wrong key or modified data fails to decrypt rather than returning garbage. The ¦licenseKey¦ is derived per service. The SDK's ¦fetchBundle()¦ and ¦unsealBundle()¦ handle it.

# TLS (HTTPS)

**Basics:** the lock in the browser. Everything between your server and Daywalker is encrypted.

**Deeper:** required for every call. Signatures and DPoP add application-level proof on top; they don't replace TLS.

# Scopes and services

**Basics:** one token can cover several of your apps, and you can ask for only the ones you need.

**Deeper:** ¦scope¦ narrows a grant to a subset of services (least privilege), and the result is listed in ¦services¦ and ¦aud¦. See [One token, several services](/docs/multiple-services).

# Rate limiting

**Basics:** too many requests in a short time get a ¦429¦. Wait for the ¦Retry-After¦ time and try again.

**Deeper:** limits apply per caller and per token; use backoff with jitter. The SDK retries automatically.
`),
};
