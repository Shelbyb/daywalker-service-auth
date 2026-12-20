# Consent and monthly unique users: design

Status: implemented on `claude/upbeat-franklin-ad217e`. The public-facing description is `docs/privacy-policy.md` (draft, needs legal review).

## Decisions

| Topic | Decision |
| --- | --- |
| Consent settings | Text and on/off per account and per application. Platform-wide and per-region kill switches. Every change is audited by field. |
| SDK | Fetches the form and settings for its account and application from `GET /api/v1/consent/config`. No code change on the customer's site. |
| Consent granted (anonymous) | First-party cookie `sa_vid` with a random ID, expiring at month end. Fingerprint instead only when the platform admin toggle and the application's setting are on, and the SDK sends a valid hash. |
| Consent declined or not given (anonymous) | Nothing issued, stored or counted. |
| Signed in to the site | Counted once a month by a hash of the site's own account ID, keyed to the application, whether they accepted or declined. No cookie, no fingerprint. |
| Counting | One HyperLogLog per application per month in Valkey (`consent:visitors:{appId}:{YYYY-MM}`). Only an approximate total is kept. |
| Valkey down | Fail open. The answer is still returned, and the visit is not added to the count. |
| Privacy policy | Describes exactly the above. Fingerprinting is off by default and must be updated before any region turns it on. Lawyer review before publishing. |

## Why one count for signed-in users

Signed-in users use the account hash in the same HyperLogLog as cookie identifiers. A signed-in user who accepts gets no cookie, so they are counted once, not twice. A person who is signed in on one device and anonymous on another is counted twice. This is accepted and is stated in the policy as a limit of approximate counting.

## Fingerprint signals (proposed, needs sign-off)

The browser SDK combines only these signals and hashes them before sending:

- user agent
- language list
- screen size and colour depth
- time zone
- hardware concurrency

Excluded: canvas, WebGL, audio, font lists, and IP address. The server never stores the signals or the raw hash. It derives an identifier with HMAC-SHA256 keyed by `CONSENT_FINGERPRINT_SECRET` (falling back to `ENCRYPTION_SECRET`), per application and month, so the identifier can't be linked across applications or months.

## Endpoint: `POST /api/v1/consent/identify`

Body: `{ applicationUuid, consent?, fingerprint?, region? }`. `consent` may be omitted, which means not given.

| Case | Result | Stored / counted |
| --- | --- | --- |
| Form off for region or platform | `identified: false`, reason | Nothing |
| Signed in (any answer) | `identified: false, signedIn: true, counted` | Account hash in the monthly count, no cookie |
| Anonymous, declined or not given | `identified: false, reason: declined` | Nothing |
| Anonymous, accepted, fingerprint allowed and valid | `method: fingerprint` | Fingerprint identifier in the count, no cookie |
| Anonymous, accepted, otherwise | `method: cookie`, `Set-Cookie: sa_vid` | Cookie identifier in the count |

## Limits

- Counts are approximate (HyperLogLog, about 1%).
- A person on two devices, or signed in on one and not the other, can be counted twice.
- Cookies are cleared by the visitor or the browser. The identifier then changes and the visitor is counted again that month.

## Not yet done

- Lawyer review of the privacy policy.
- Browser SDK for fingerprinting. Until it exists, the server path is unused.
- Admin UI for the fingerprint toggle.
