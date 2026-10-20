import { HOST, md, type DocPage } from "../types";

export const billingAndEntitlements: DocPage = {
  slug: "billing-and-entitlements",
  title: "Billing and entitlements",
  description: "How tiers and per-service entitlements decide what an account can use, and how Stripe Checkout and the webhooks grant it.",
  group: "Operations",
  apiTag: "Billing",
  body: md(`
# Tiers and entitlements

Two independent things decide what an account can use:

| | Tier | Entitlement |
|---|---|---|
| Granularity | One per user | One row per (user, service) pair |
| What it sets | Rate limits and token allowance | Access to a single service |
| Where it lives | ¦user.tierId¦ | ¦user_entitlements¦ |
| Changed by | Checkout, subscription webhooks, admin | Checkout, provisioning webhook, admin |

A tier carries ¦price¦, ¦billingFrequency¦ (¦FREE¦, ¦MONTHLY¦ or ¦YEARLY¦), ¦rateLimitPerMinute¦, ¦rateLimitPerHour¦ and ¦maxTokensPerUser¦, and it can bundle a set of services. An entitlement is just a grant: the user may use that service, whatever tier they are on.

> Buying a tier sets ¦tierId¦. Buying a single service grants an entitlement. They are stored separately and neither implies the other.

# Reading tiers

¦GET /api/v1/tiers¦ needs the ¦tiers:read¦ scope. Non-admins always get active, non-archived tiers only, and any ¦DRAFT¦ or ¦TESTING¦ services nested under a tier are filtered out of the response.

¦¦¦bash curl
curl ${HOST}/api/v1/tiers -H "Authorization: Bearer ¡DAYWALKER_API_KEY"
¦¦¦

¦¦¦json
{
  "success": true,
  "tiers": [
    {
      "id": "clx1tier0001",
      "name": "Pro",
      "slug": "pro",
      "price": 29,
      "billingFrequency": "MONTHLY",
      "rateLimitPerMinute": 300,
      "rateLimitPerHour": 10000,
      "maxTokensPerUser": 25,
      "isDefault": false,
      "isActive": true,
      "isArchived": false,
      "services": [{ "id": "clx1svc0001", "slug": "fast-geo-ip", "name": "Fast Geo IP" }]
    }
  ]
}
¦¦¦

Admins get more: ¦?includeArchived=true¦ and ¦?status=ACTIVE|ARCHIVED|ALL¦, plus ¦?sortBy=price|name|status¦ and ¦?sortOrder=asc|desc¦ (default ¦price¦ ascending). Those query parameters are ignored for non-admins, who are pinned to ¦ACTIVE¦.

¦GET /api/v1/tiers/:id¦ returns one tier. Creating, updating and archiving tiers (¦POST /api/v1/tiers¦, ¦PATCH¦ / ¦DELETE /api/v1/tiers/:id¦, ¦POST /api/v1/tiers/bulk¦) all require an admin with ¦tiers:write¦. Slugs are normalised to lowercase with anything outside ¦a-z0-9_-¦ replaced by a hyphen, and a duplicate slug is a ¦409¦.

# Reading entitlements

¦GET /api/v1/entitlements¦ needs ¦entitlements:read¦. A normal user always gets their own grants — the ¦?userId=¦ parameter is only honoured for admins, so a user cannot read someone else's list by passing an id.

¦¦¦bash curl
curl ${HOST}/api/v1/entitlements -H "Authorization: Bearer ¡DAYWALKER_API_KEY"
¦¦¦

¦¦¦json
{
  "success": true,
  "entitlements": [
    {
      "id": "clx1ent0001",
      "userId": "clx1usr0001",
      "serviceId": "clx1svc0001",
      "grantedAt": "2025-03-04T10:12:44.120Z",
      "deletedAt": null,
      "service": { "id": "clx1svc0001", "slug": "fast-geo-ip", "name": "Fast Geo IP", "stage": "LIVE" }
    }
  ]
}
¦¦¦

Entitlements for services that are still ¦DRAFT¦ or ¦TESTING¦ are filtered out for non-admins: the grant exists in the database but stays dormant and invisible until the service goes ¦LIVE¦.

Admins can grant and revoke directly with ¦entitlements:write¦:

- ¦POST /api/v1/entitlements¦ with ¦{ "userId": "…", "serviceId": "…" }¦ returns ¦201¦. If the service is not ¦LIVE¦ yet, the response says so in ¦message¦ while still recording the grant.
- ¦DELETE /api/v1/entitlements?userId=…&serviceId=…¦ revokes it. The ids may also be sent in the body.

A grant is an upsert on ¦(userId, serviceId)¦, so granting twice is harmless, and re-granting a revoked one clears ¦deletedAt¦ rather than creating a duplicate. A revoke is a soft delete. Granting against a deactivated or archived service is refused.

# Creating a checkout session

¦POST /api/v1/billing/checkout¦ requires the ¦tokens:write¦ scope **and** a signed-in user session — an API key alone gets ¦403 Forbidden¦, because the purchase is attributed to a specific account.

Send exactly one target: ¦tierId¦, ¦tierSlug¦, ¦serviceId¦ or ¦serviceSlug¦. A tier target wins if both are present. With none of them you get ¦400¦.

¦¦¦bash curl
curl -X POST ${HOST}/api/v1/billing/checkout \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer ¡SESSION_TOKEN" \\
  -d '{"tierSlug":"pro"}'
¦¦¦

¦¦¦javascript Node.js
const res = await fetch("${HOST}/api/v1/billing/checkout", {
  method: "POST",
  headers: { "Content-Type": "application/json", Authorization: "Bearer " + sessionToken },
  body: JSON.stringify({ tierSlug: "pro" }),
});
const { checkoutUrl } = await res.json();
window.location.href = checkoutUrl; // hand the user to Stripe
¦¦¦

What the route does, in order:

1. Resolves the target. A tier that is inactive, archived or soft-deleted is a ¦400¦; an unknown one is a ¦404¦.
2. For a service target, the service must be visible to the caller's role and must be ¦ACTIVE¦ and not soft-deleted, otherwise ¦400¦ or ¦404¦. Standalone services are priced at **19.00**.
3. Reads the currency from the ¦stripe_currency¦ setting, defaulting to ¦usd¦.
4. Short-circuits free tiers: ¦price === 0¦ switches ¦tierId¦ immediately, records ¦billing.tier.change¦ and returns ¦{ "success": true, "isFree": true }¦. No Stripe call happens.
5. Otherwise creates a Stripe Checkout session — ¦mode: "subscription"¦ when the tier's ¦billingFrequency¦ maps to a ¦month¦ or ¦year¦ interval, ¦mode: "payment"¦ otherwise.

¦¦¦json
{
  "success": true,
  "mode": "test",
  "sessionId": "cs_test_a1B2c3…",
  "checkoutUrl": "https://checkout.stripe.com/c/pay/cs_test_a1B2c3…",
  "currency": "usd",
  "amount": 29,
  "itemName": "Pro",
  "itemType": "TIER",
  "message": "Redirecting to Stripe Checkout for Pro"
}
¦¦¦

The session carries ¦client_reference_id¦ (the user id) and ¦metadata¦ of ¦{ userId, itemType, itemId }¦, copied onto the subscription or payment intent as well. That metadata is the only thing the webhook uses to work out what to grant, which is why a session created outside this route cannot grant anything.

If no Stripe key is configured the route returns ¦503¦ in production. Outside production it instead **simulates** the purchase — switching the tier or granting the entitlement directly — and marks the response ¦"simulated": true¦ with ¦"mode": "simulated"¦. Treat that flag as a loud signal that you are not talking to Stripe.

# What happens on return

Stripe sends the user back to your own origin — never a caller-supplied URL, which rules out open redirects:

| Outcome | Redirect |
|---|---|
| Paid | ¦/?checkout=success&session_id=<CHECKOUT_SESSION_ID>¦ |
| Abandoned | ¦/?checkout=cancelled¦ |

> The redirect is cosmetic. Nothing in the API reads ¦?checkout=success¦, and no access is granted on return. Entitlements and tier changes are applied **only** by the Stripe webhook, after Stripe confirms payment.

So a user may land back on the site a moment before the webhook has been processed. Re-read ¦GET /api/v1/entitlements¦ or the user's tier rather than trusting the query string, and poll briefly if the change has not appeared yet.

# Stripe webhook

¦POST /api/v1/webhooks/stripe¦. Point the Stripe Dashboard at it and paste the signing secret (¦whsec_…¦) into Admin → Settings → Stripe; it is read from the ¦stripe_webhook_secret¦ setting. Without it the endpoint answers ¦503¦ and processes nothing.

Subscribe these events:

- ¦checkout.session.completed¦
- ¦checkout.session.async_payment_succeeded¦
- ¦customer.subscription.updated¦
- ¦customer.subscription.deleted¦

Authentication is the ¦Stripe-Signature¦ header. The handler reads the **exact raw body** and passes it to ¦stripe.webhooks.constructEvent¦, which is a local HMAC check against the signing secret — the Stripe API key is not involved, so signature verification still works when no key is configured. A missing header is ¦400 Missing Stripe-Signature¦; a bad one is ¦400 Invalid signature¦.

Stripe retries deliveries, so every event id is recorded in ¦processed_webhook_events¦ once applied. A replay of an id already seen returns ¦200 { "received": true, "duplicate": true }¦ and changes nothing.

What each event changes:

| Event | Effect |
|---|---|
| ¦checkout.session.completed¦, ¦checkout.session.async_payment_succeeded¦ | ¦itemType: "TIER"¦ sets the user's ¦tierId¦; ¦"SERVICE"¦ grants the entitlement. Stores ¦stripeCustomerId¦ and, for subscriptions, ¦stripeSubscriptionId¦ |
| ¦customer.subscription.updated¦ | Only acts when the status became ¦canceled¦, ¦unpaid¦ or ¦incomplete_expired¦ |
| ¦customer.subscription.deleted¦ | Moves the user to the default tier and clears ¦stripeSubscriptionId¦ |
| anything else | Acknowledged with ¦200¦ so Stripe stops retrying |

Checkout sessions are only applied when ¦payment_status¦ is ¦paid¦ or ¦no_payment_required¦ — delayed payment methods arrive later as ¦async_payment_succeeded¦. A session whose metadata is missing or whose user no longer exists is logged and skipped, not failed.

Successful handling writes ¦billing.tier.purchased¦, ¦billing.service.purchased¦ or ¦billing.subscription.ended¦ to the audit log with a ¦SYSTEM¦ actor of ¦stripe¦. A handler that throws returns ¦500¦ on purpose, so Stripe retries later; the event id is not marked processed in that case.

¦¦¦json
{ "received": true }
¦¦¦

# Provisioning webhook

¦POST /api/v1/webhooks/provision¦ is the non-Stripe path: an external billing system telling Daywalker to grant or revoke one service for one email address.

It authenticates on the ¦x-webhook-secret¦ header, compared against the ¦WEBHOOK_SECRET¦ environment variable in constant time. It fails closed — if ¦WEBHOOK_SECRET¦ is unset the endpoint returns ¦503¦ rather than accepting anything, because provisioning grants paid access.

¦¦¦bash curl
curl -X POST ${HOST}/api/v1/webhooks/provision \\
  -H "Content-Type: application/json" \\
  -H "x-webhook-secret: ¡WEBHOOK_SECRET" \\
  -d '{"email":"customer@example.com","serviceSlug":"fast-geo-ip","action":"grant"}'
¦¦¦

All three fields — ¦email¦, ¦serviceSlug¦ and ¦action¦ (¦grant¦ or ¦revoke¦) — are required, otherwise ¦400¦. An unknown ¦serviceSlug¦ is a ¦404¦.

On ¦grant¦ for an email with no account yet, a ¦USER¦ account is auto-provisioned from the email (the local part becomes the name) and an invite email is sent so the customer sets their own password. No password is ever generated or returned. On ¦revoke¦ for an unknown email you get ¦404¦ — there is nothing to revoke.

¦¦¦json
{
  "success": true,
  "message": "Entitlement for service 'Fast Geo IP' granted to customer@example.com",
  "entitlement": {
    "id": "clx1ent0001",
    "userId": "clx1usr0001",
    "serviceId": "clx1svc0001",
    "grantedAt": "2025-03-04T10:12:44.120Z",
    "deletedAt": null
  }
}
¦¦¦

Both actions are audited as ¦billing.entitlement.grant¦ or ¦billing.entitlement.revoke¦ with a ¦SYSTEM¦ actor of ¦webhook:provision¦.

| | Stripe webhook | Provisioning webhook |
|---|---|---|
| Authentication | ¦Stripe-Signature¦ HMAC over the raw body | ¦x-webhook-secret¦ constant-time compare |
| Identifies the user by | ¦metadata.userId¦ / ¦client_reference_id¦ | ¦email¦ |
| Can change | Tier and entitlements | Entitlements only |
| Can create accounts | No | Yes, on ¦grant¦ |
| Replay protection | Event ids in ¦processed_webhook_events¦ | None — the operations are idempotent instead |

# What billing does not change

Billing decides **who may use a service**. It does not relax the authentication rules:

- Your service still authenticates with [client credentials](/docs/client-credentials) and still needs DPoP proofs.
- Per-request rate limits still come from the service and tier configuration; see [Troubleshooting](/docs/troubleshooting) if you are getting ¦429¦.
- An entitlement cannot resurrect a revoked, suspended or archived service, and it has no effect while a service is ¦DRAFT¦ or ¦TESTING¦.
- A tier change takes effect on the next token validation; tokens already issued are not reissued.

Endpoint-by-endpoint details are in the [API reference](/docs/api).
`),
};
