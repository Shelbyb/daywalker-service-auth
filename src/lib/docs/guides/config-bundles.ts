import { HOST, md, type DocPage } from "../types";

export const configBundles: DocPage = {
  slug: "config-bundles",
  title: "Config bundles",
  description: "Fetch your service's sealed configuration and open it with the hourly license key Daywalker derives for your credentials.",
  group: "Authentication",
  apiTag: "Service Catalog",
  body: md(`
# What a sealed config bundle is

A **config bundle** is your service's runtime configuration, delivered as an AES-256-GCM ciphertext instead of plain JSON. Daywalker seals it with a ¦licenseKey¦ that is derived from a secret only Daywalker holds, your service slug, the key ID behind your credentials and the current clock hour. Nobody who intercepts the response can read it, and a bundle sealed for one client's key ID cannot be opened with another's.

¦¦¦
client -- POST /api/v1/oauth/token          --> access_token + licenseKey (per service)
client -- POST /api/v1/services/:slug/bundle --> { iv, tag, ciphertext }
client -- unseal(licenseKey, bundle)         --> plain config JSON
¦¦¦

Two things to keep straight:

- The **bundle endpoint** returns only the sealed blob. It never returns the key that opens it.
- The **key** comes from [the token endpoint](/docs/client-credentials) (¦licenseKey¦ and the per-service ¦licenses¦ map) and from [validate](/docs/validating-tokens) (¦licenseKey¦ plus ¦licenseExpiresAt¦).

> The underlying service secret is generated server side, stored encrypted at rest and is never sent to a client. You cannot derive a license key yourself from anything Daywalker gives you; you receive the already-derived key over an authenticated channel.

# How the licenseKey is derived

Daywalker derives a 32-byte key with **HKDF-SHA256** and hex-encodes it, so the ¦licenseKey¦ you receive is a 64-character hex string.

| HKDF input | Value |
|---|---|
| Hash | ¦sha256¦ |
| IKM (input keying material) | the service secret: 32 random bytes, hex-encoded, held only by Daywalker |
| Salt | ¦serviceSlug + keyId + windowIndex¦ — the three values concatenated as UTF-8, no separator |
| Info | ¦daywalker-license-v1¦ |
| Length | 32 bytes, returned hex-encoded |

¦windowIndex¦ is ¦Math.floor(Date.now() / 3600000)¦ — the number of whole hours since the Unix epoch. Windows are therefore aligned to the top of the UTC hour, not to the moment you authenticated, and ¦expiresAt¦ is ¦(windowIndex + 1) * 3600000¦ as an ISO timestamp.

This is what Daywalker runs server side, shown so you can reason about the inputs:

¦¦¦typescript
const salt = serviceSlug + keyId + windowIndex;      // e.g. "fast-geo-ip" + "key_8f3a…" + "488123"
const derived = crypto.hkdfSync("sha256", serviceSecret, salt, "daywalker-license-v1", 32);
const licenseKey = Buffer.from(derived).toString("hex");
¦¦¦

Change any one input and the key changes completely:

- a different ¦keyId¦ (a different registered signing key) gets a different key for the same service;
- a different service slug gets a different key for the same client;
- the next hour gets a different key for everybody.

# Rotation and the grace period

Keys roll over on the hour. During the **first 5 minutes** of a window, both the current key and the previous one are accepted, so a bundle fetched at 10:59:58 can still be opened at 11:00:30.

| Constant | Value |
|---|---|
| ¦LICENSE_WINDOW_MS¦ | ¦3600000¦ (1 hour) |
| ¦LICENSE_GRACE_PERIOD_MS¦ | ¦300000¦ (5 minutes) |
| ¦LICENSE_INFO¦ | ¦daywalker-license-v1¦ |

Practical consequences:

1. Treat ¦licenseExpiresAt¦ as a hard deadline for the key, not for the bundle contents.
2. If an unseal fails just after the hour, retry with the previous window's key before treating it as an error — that is exactly what the grace period is for.
3. An admin can rotate the service secret (¦POST /api/v1/admin/services/:id/rotate-secret¦). Every outstanding license key for that service stops working immediately, including keys still inside their hour. Re-authenticate to get a fresh one.

# The sealed payload format

¦sealConfigBundle¦ JSON-stringifies the payload, encrypts it under the 32-byte key with AES-256-GCM and a fresh 12-byte IV, and returns three base64 strings:

¦¦¦json
{
  "iv": "9cJ3hS2qV1pLd0Zu",
  "tag": "Yx2Qf7m3sOa1Zb9Lh4Tn1g==",
  "ciphertext": "k7Qw3f…"
}
¦¦¦

| Field | Encoding | Notes |
|---|---|---|
| ¦iv¦ | base64 | 12 random bytes, new on every fetch |
| ¦tag¦ | base64 | 16-byte GCM authentication tag |
| ¦ciphertext¦ | base64 | AES-256-GCM over the UTF-8 JSON payload |

Two fetches of the same configuration produce completely different ciphertexts, because the IV is random each time. Do not use the ciphertext as a cache key or a change detector.

Inside, once opened:

¦¦¦json
{
  "serviceSlug": "fast-geo-ip",
  "dataKeySalt": "3f91c0a7b45d28e6f1a0c3b7d9e24f58",
  "features": {
    "exclusiveTier": false,
    "stage": "LIVE",
    "rateLimitPerMinute": 60,
    "rateLimitPerHour": 1000
  },
  "issuedAt": "2025-03-04T10:12:44.120Z",
  "expiresAt": "2025-03-04T11:00:00.000Z"
}
¦¦¦

- ¦dataKeySalt¦ is 16 fresh random bytes, hex-encoded, generated per fetch. It is a salt for your own data-key derivation, not a key, and it is **not stable** between fetches — derive from it and persist what you derive, or re-fetch.
- ¦features.stage¦ is ¦DRAFT¦, ¦TESTING¦ or ¦LIVE¦, and ¦features.exclusiveTier¦ reports whether the service is tier-exclusive.
- ¦features.rateLimitPerMinute¦ and ¦features.rateLimitPerHour¦ are the service's configured limits.
- ¦expiresAt¦ is the end of the license key's hour, mirrored at the top level of the response.

# Fetch a bundle

¦POST /api/v1/services/:slug/bundle¦ — the path segment accepts the service **slug** (matched case-insensitively) or the service **id**. The request body is ignored; send none, or an empty one.

You must authenticate as the service. Either credential works:

- ¦Authorization: DPoP <access_token>¦ plus a fresh [DPoP proof](/docs/client-credentials#sender-constrained-tokens-dpop), or
- an [RFC 9421 signed request](/docs/request-signing) with ¦Authorization: Bearer <DAYWALKER_API_KEY>¦.

¦¦¦bash curl
curl -X POST ${HOST}/api/v1/services/fast-geo-ip/bundle \\
  -H "Authorization: DPoP ¡ACCESS_TOKEN" \\
  -H "DPoP: ¡DPOP_PROOF"
¦¦¦

¦¦¦typescript Node.js SDK
import { daywalker } from "@shelbyb/daywalker-sdk";

// fetches the sealed bundle and opens it with the license key from your grant
const config = await daywalker().fetchBundle({ serviceSlug: "fast-geo-ip" });
¦¦¦

¦¦¦javascript Node.js
const res = await fetch("${HOST}/api/v1/services/fast-geo-ip/bundle", {
  method: "POST",
  headers: { Authorization: "DPoP " + accessToken, DPoP: dpopProof },
});
const { bundle, expiresAt } = await res.json();
¦¦¦

¦¦¦python Python
res = requests.post(
    "${HOST}/api/v1/services/fast-geo-ip/bundle",
    headers={"Authorization": f"DPoP {access_token}", "DPoP": dpop_proof},
)
sealed = res.json()["bundle"]
¦¦¦

A successful call returns ¦200¦ with ¦Cache-Control: no-store¦:

¦¦¦json
{
  "serviceSlug": "fast-geo-ip",
  "bundle": { "iv": "9cJ3hS2qV1pLd0Zu", "tag": "Yx2Qf7m3sOa1Zb9Lh4Tn1g==", "ciphertext": "k7Qw3f…" },
  "issuedAt": "2025-03-04T10:12:44.120Z",
  "expiresAt": "2025-03-04T11:00:00.000Z"
}
¦¦¦

Every fetch is written to the audit log as ¦service.bundle_fetch¦ with your key ID, domain and IP; a fetch rejected because the service is revoked is logged as ¦service.bundle_rejected¦.

# Checks the endpoint runs

In order, before anything is sealed:

1. The path segment is non-empty, otherwise ¦400 INVALID_REQUEST¦.
2. Your credentials resolve to a caller, otherwise ¦401 UNAUTHORIZED¦ (or the specific credential error).
3. The service exists, otherwise ¦404 SERVICE_NOT_FOUND¦.
4. Your grant covers that service, otherwise ¦403 SERVICE_NOT_GRANTED¦.
5. Your signing key's domain is not revoked, and — if the service has registered domains — your domain is one of them.
6. The service is not revoked, suspended, archived or inactive.
7. Your credentials carry a key ID, otherwise ¦401 INVALID_CREDENTIALS¦. The key ID is part of the HKDF salt, so there is no bundle without one.

# Unseal it

Decrypt with the ¦licenseKey¦ from your grant. Convert the hex key to 32 raw bytes, base64-decode the three fields, set the auth tag, and parse the plaintext as JSON.

¦¦¦typescript Node.js SDK
import { unsealBundle } from "@shelbyb/daywalker-sdk";

const config = await unsealBundle(licenseKey, sealed, "fast-geo-ip");
¦¦¦

¦¦¦javascript Node.js
import crypto from "node:crypto";

function unseal(licenseKey, sealed) {
  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    Buffer.from(licenseKey, "hex"),           // 64 hex chars -> 32 bytes
    Buffer.from(sealed.iv, "base64"),
  );
  decipher.setAuthTag(Buffer.from(sealed.tag, "base64"));
  const plain = Buffer.concat([
    decipher.update(Buffer.from(sealed.ciphertext, "base64")),
    decipher.final(),                          // throws if the key or tag is wrong
  ]);
  return JSON.parse(plain.toString("utf8"));
}
¦¦¦

¦¦¦python Python
from base64 import b64decode
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

def unseal(license_key: str, sealed: dict) -> dict:
    aes = AESGCM(bytes.fromhex(license_key))
    plain = aes.decrypt(
        b64decode(sealed["iv"]),
        b64decode(sealed["ciphertext"]) + b64decode(sealed["tag"]),  # GCM expects tag appended
        None,
    )
    return json.loads(plain)
¦¦¦

¦¦¦go Go
key, _ := hex.DecodeString(licenseKey)
block, _ := aes.NewCipher(key)
gcm, _ := cipher.NewGCM(block)
iv, _ := base64.StdEncoding.DecodeString(sealed.IV)
ct, _ := base64.StdEncoding.DecodeString(sealed.Ciphertext)
tag, _ := base64.StdEncoding.DecodeString(sealed.Tag)
plain, err := gcm.Open(nil, iv, append(ct, tag...), nil)
¦¦¦

Note the shape difference: Node keeps the tag separate (¦setAuthTag¦), while Python's and Go's GCM APIs expect ¦ciphertext + tag¦ as one buffer. That mismatch is the most common cause of a "wrong key" error that is really a wrong layout.

AES-GCM is authenticated, so a wrong key, a wrong window or a tampered blob all fail the same way: ¦final()¦ throws. You never get plausible-looking garbage.

# Handling rotation in your client

A practical loop:

1. Keep the ¦licenseKey¦ and ¦licenseExpiresAt¦ from your most recent grant or validate response.
2. Fetch the bundle, unseal it, and hold the plaintext config in memory — not the sealed blob.
3. If unsealing fails and you still hold the previous hour's key, try that one too (the 5-minute grace window).
4. If both fail, re-authenticate to get a current ¦licenseKey¦ and fetch again. A rotated service secret always needs this.
5. Never persist a license key past ¦licenseExpiresAt¦, and never log it.

> Refetching the bundle alone does not refresh the key: the server seals with the key for the hour it is in, so a stale key cannot open a fresh bundle.

# Errors

| Status | Error | Meaning |
|---|---|---|
| 400 | ¦INVALID_REQUEST¦ | No service identifier or slug in the path |
| 401 | ¦UNAUTHORIZED¦ | No client credentials on the request |
| 401 | ¦ACCESS_TOKEN_EXPIRED¦ | Refresh the token and retry |
| 401 | ¦INVALID_ACCESS_TOKEN¦ | Token is not valid |
| 401 | ¦DPOP_REQUIRED¦ / ¦INVALID_DPOP_PROOF¦ | Missing proof, wrong scheme, or a proof from another key |
| 401 | ¦SESSION_REVOKED¦ | The refresh-token family was revoked; authenticate again |
| 401 | ¦INVALID_API_KEY¦ | The credentials behind the token are no longer active |
| 401 | ¦INVALID_CREDENTIALS¦ | No key ID could be identified, so no key can be derived |
| 403 | ¦SERVICE_NOT_GRANTED¦ | Your grant does not cover this service |
| 403 | ¦DOMAIN_REVOKED¦ | Your signing key's domain has been revoked |
| 403 | ¦DOMAIN_MISMATCH¦ | The signed domain is not registered for this service |
| 403 | ¦SERVICE_REVOKED¦ / ¦SERVICE_SUSPENDED¦ / ¦SERVICE_INACTIVE¦ | The service is not currently usable; an admin must restore it |
| 404 | ¦SERVICE_NOT_FOUND¦ | No service with that slug or id |

More on diagnosing these in [Troubleshooting](/docs/troubleshooting) and the [API reference](/docs/api).
`),
};
