import { HOST, md, type DocPage } from "../types";

export const serviceLifecycle: DocPage = {
  slug: "service-lifecycle",
  title: "Service lifecycle",
  description: "Every service status, what it does to validation, visibility and existing tokens, and who can change it.",
  group: "Operations",
  apiTag: "Service Catalog",
  body: md(`
# What a status is

A service doesn't store a single status column. It stores five fields, and the status you see in the dashboard and the API is **derived** from them:

- ¦stage¦ is ¦DRAFT¦, ¦TESTING¦ or ¦LIVE¦ (default ¦LIVE¦).
- ¦status¦ is ¦ACTIVE¦, ¦SUSPENDED¦ or ¦REVOKED¦ (default ¦ACTIVE¦).
- ¦isActive¦ is the on/off switch (default true).
- ¦isArchived¦ takes the service out of circulation without deleting it (default false).
- ¦revokedAt¦ is set, with ¦revokedReason¦, the moment a service is revoked.

They are collapsed to one of seven values in a fixed order of precedence. The first match wins:

1. ¦REVOKED¦ if ¦revokedAt¦ is set or ¦status¦ is ¦REVOKED¦.
2. ¦SUSPENDED¦ if ¦status¦ is ¦SUSPENDED¦.
3. ¦ARCHIVED¦ if ¦isArchived¦ is true.
4. ¦DRAFT¦ if ¦stage¦ is ¦DRAFT¦.
5. ¦TESTING¦ if ¦stage¦ is ¦TESTING¦.
6. Otherwise ¦ACTIVE¦ or ¦INACTIVE¦, depending on ¦isActive¦.

That order matters: revoking a service in ¦TESTING¦ reads back as ¦REVOKED¦, not ¦TESTING¦, and suspending an archived service reads back as ¦SUSPENDED¦.

# Every status at a glance

| Status | Validation | In the catalog | Usable by existing tokens |
|---|---|---|---|
| ¦ACTIVE¦ | Passes | Everyone | Yes |
| ¦TESTING¦ | Only for tokens owned by an administrator | Administrators only | Only administrator-owned tokens |
| ¦DRAFT¦ | Always rejected | Administrators only | No |
| ¦INACTIVE¦ | Always rejected | Everyone | No |
| ¦ARCHIVED¦ | Always rejected | Administrators only, and only when they ask for archived services | No |
| ¦SUSPENDED¦ | Always rejected | Everyone | No |
| ¦REVOKED¦ | Always rejected, and audited | Administrators only | No |

"Usable" is the same test the access token grant uses, so a service that can't validate also disappears from the ¦services¦ list on a new access token.

# ACTIVE

The normal state: ¦stage LIVE¦, ¦status ACTIVE¦, ¦isActive¦ true, ¦isArchived¦ false. Validation runs all the usual checks, the service appears in ¦GET /api/v1/services¦ for every authenticated caller, and it is included in access tokens and config bundles.

# TESTING

¦stage TESTING¦ with ¦isActive¦ true. The service is live enough to validate, but only for tokens whose **owner** is an administrator. Any other token is rejected with ¦403¦ and the message that the service only accepts administrator tokens; the usage log records the reason ¦STAGE_REJECTION¦.

Successful validations in ¦TESTING¦ are marked: the response carries ¦stage: "testing"¦ and an ¦X-Service-Stage: testing¦ header, so a client can tell it is talking to a service that isn't published yet.

Non-administrators never see the service in the catalog, and ¦GET /api/v1/services/{id}¦ answers ¦404 Not Found¦ for them rather than ¦403¦, so hidden services can't be enumerated.

# DRAFT

¦stage DRAFT¦. The service exists only for administrators to set up. It never validates, for anyone: every attempt is a ¦403¦ saying the service is in draft, logged as ¦STAGE_REJECTION¦. Non-administrators can't see it or issue tokens against it.

Entitlements can still be granted to a ¦DRAFT¦ service, but they lie dormant. The grant response says so explicitly, and the entitlement is filtered out of ¦GET /api/v1/entitlements¦ for non-administrators until the service goes live.

# INACTIVE

¦stage LIVE¦ and ¦status ACTIVE¦, but ¦isActive¦ false: the service is published and visible, simply switched off. Validation is rejected with ¦403¦ and a message saying the service is currently inactive, logged as ¦SERVICE_INACTIVE¦. Config bundles return ¦403 SERVICE_INACTIVE¦.

Because the stage is still ¦LIVE¦ and nothing is revoked, an ¦INACTIVE¦ service stays in the catalog for everyone. It also can't be added to a token as an additional service.

# ARCHIVED

¦isArchived¦ true and ¦isActive¦ false: retired, but kept for its history and usage logs. It behaves like ¦INACTIVE¦ for validation and returns ¦403 SERVICE_INACTIVE¦ for config bundles.

In the catalog, archived services are excluded unless the caller is an administrator **and** asks for them with ¦?includeArchived=true¦, ¦?status=ARCHIVED¦ or ¦?status=ALL¦. Non-administrators can never see archived services, whatever they pass.

¦DELETE /api/v1/services/{id}¦ doesn't really delete: it sets ¦deletedAt¦ along with ¦isArchived¦ true and ¦isActive¦ false. Treat deletion as archiving with a tombstone.

# SUSPENDED

¦status SUSPENDED¦ with ¦isActive¦ false. This is the deliberate "stop serving this, temporarily" switch, usually for billing or abuse. Validation returns ¦403 SERVICE_SUSPENDED¦, config bundles return ¦403 SERVICE_SUSPENDED¦, and the access token grant lists the service under ¦unavailable¦ with the reason ¦suspended¦.

The service stays visible in the catalog, so owners can see why their calls stopped. Suspension is reversible and keeps ¦stage LIVE¦.

# REVOKED

¦status REVOKED¦ with ¦revokedAt¦ and, optionally, ¦revokedReason¦ recorded. This is the hard stop:

- Validation returns ¦403 SERVICE_REVOKED¦ and writes a ¦token.validate_rejected¦ audit entry.
- Config bundles return ¦403 SERVICE_REVOKED¦ and write a ¦service.bundle_rejected¦ audit entry.
- Asking for the service in ¦scope¦ on the token endpoint returns ¦403 access_denied¦ with ¦code: "SERVICE_REVOKED"¦; if every covered service is revoked the whole grant fails the same way.
- The service is hidden from non-administrators in the catalog and in entitlement listings.

Revocation never touches the user's API tokens. Their tokens stay ¦ACTIVE¦ and keep working for any other service they cover, which is exactly what you want when one service of several is pulled.

# Stage, status and the on/off switch

The three dimensions are independent, so they compose:

| Question | Field |
|---|---|
| Is it published yet? | ¦stage¦, as ¦DRAFT¦, then ¦TESTING¦, then ¦LIVE¦ |
| Has it been stopped administratively? | ¦status¦, as ¦SUSPENDED¦ or ¦REVOKED¦ |
| Is it serving traffic right now? | ¦isActive¦, with ¦isArchived¦ for retirement |

Setting a derived status writes all of them at once, so you rarely need to think about the fields individually.

# Who can change a status, and how

Every one of these endpoints requires an administrator. That means either a user session whose role is ¦ADMIN¦, or client credentials carrying the scope shown below, which authenticate as an administrator. A non-administrator session gets ¦403 Forbidden¦ with "Administrator access required". Service owners and end users cannot change a status at all.

| What you want | Endpoint | Scope |
|---|---|---|
| Set any status, with a reason | ¦POST /api/v1/admin/services/{id}/status¦ | ¦services:update¦ |
| Set the status while editing other fields | ¦PATCH /api/v1/services/{id}¦ | ¦services:write¦ |
| Create a service already in a status | ¦POST /api/v1/services¦ | ¦services:write¦ |
| Revoke it, with an audit trail | ¦POST /api/v1/admin/revoke¦ with ¦type: "service"¦ | ¦admin:revoke¦ |
| Archive and tombstone it | ¦DELETE /api/v1/services/{id}¦ | ¦services:write¦ |

The dedicated status endpoint takes the service id **or** slug in the path:

¦¦¦bash curl
curl -X POST ${HOST}/api/v1/admin/services/gigpulse/status \\
  -H "Authorization: Bearer ¡SESSION_JWT" -H "Content-Type: application/json" \\
  -d '{"status":"SUSPENDED","reason":"Payment overdue"}'
¦¦¦

¦¦¦javascript Node.js
const res = await fetch(¦${HOST}/api/v1/admin/services/gigpulse/status¦, {
  method: "POST",
  headers: { Authorization: ¦Bearer ¡{sessionJwt}¦, "Content-Type": "application/json" },
  body: JSON.stringify({ status: "SUSPENDED", reason: "Payment overdue" }),
});
¦¦¦

It answers with ¦ok: true¦, the ¦serviceSlug¦, the stored ¦status¦ and ¦updatedAt¦. An unknown service is ¦404 NOT_FOUND¦; a body that isn't JSON, or a ¦status¦ outside the seven values, is ¦400 INVALID_REQUEST¦.

Revoking through the admin revoke endpoint takes a slug or an id as ¦target¦ and goes through the same status update, plus an ¦admin.revoke_service¦ audit entry:

¦¦¦bash
curl -X POST ${HOST}/api/v1/admin/revoke \\
  -H "Authorization: Bearer ¡SESSION_JWT" -H "Content-Type: application/json" \\
  -d '{"type":"service","target":"gigpulse","reason":"Terms violation"}'
¦¦¦

# Allowed transitions

There is no state machine. Any status can be set from any other, in one call, in either direction. What the system enforces instead is:

- Only the seven known values are accepted. Anything else is ¦400¦.
- Writing a status rewrites all five stored fields together, so you can't end up in a half-applied state.
- ¦revokedAt¦ and ¦revokedReason¦ are set when, and only when, the new status is ¦REVOKED¦. Moving a revoked service to any other status clears both, which un-revokes it and loses the recorded reason. The audit log keeps the history.

In practice services move ¦DRAFT¦ to ¦TESTING¦ to ¦ACTIVE¦ while being built, bounce between ¦ACTIVE¦ and ¦INACTIVE¦ or ¦SUSPENDED¦ in operation, and end at ¦ARCHIVED¦ or ¦REVOKED¦.

> Every change is written to the audit log: ¦admin.service_status_updated¦ from the status endpoint, ¦admin.revoke_service¦ from the revoke endpoint, and ¦service.update¦ or ¦service.delete¦ from the catalog routes. Each entry records the slug, the new status, the reason and the caller's IP.

# What a change does to existing tokens

Nothing, directly. A status change never edits, revokes or deletes an API token. The effect is all at use time:

- A token whose only service became unusable starts failing validation with that service's code, while staying ¦ACTIVE¦ itself.
- A token covering several services quietly falls back: validation serves the first service that both the token and the caller's credentials cover **and** that is usable right now.
- Access tokens already issued keep the service in their ¦services¦ claim until they expire, because the claim is a snapshot from the grant. The status is re-checked on every validation and on every refresh, so the window is short.
- Entitlements survive. Taking a service to ¦DRAFT¦ and back doesn't need the grants re-issued.

If you need to cut a client off immediately, revoke the API token, the signing key or the domain rather than changing the service status. See [Error codes](/docs/error-codes) for what each rejection looks like on the wire.

# Reading the status back

¦GET /api/v1/services¦ returns the derived ¦status¦ on each service. Administrators can filter with ¦?status=¦ and sort with ¦?sortBy=status¦, which orders them by operational interest rather than alphabetically: ¦ACTIVE¦, ¦TESTING¦, ¦DRAFT¦, ¦SUSPENDED¦, ¦REVOKED¦, ¦INACTIVE¦, ¦ARCHIVED¦. The ¦status¦ filter is ignored for non-administrators, who only ever see live services.

# One wrinkle to know about

¦POST /api/v1/services¦ and ¦PATCH /api/v1/services/{id}¦ reject an unknown status with the message "status must be one of ACTIVE, INACTIVE, ARCHIVED, DRAFT, TESTING". The check behind it actually accepts ¦SUSPENDED¦ and ¦REVOKED¦ too, so both work despite the message. Prefer the dedicated status endpoint for those two anyway: it records a reason and the right audit action.

# See also

- [Error codes](/docs/error-codes) for every status-related rejection and its HTTP status.
- [One token, several services](/docs/multiple-services) for how a multi-service token picks which service to use.
- [Billing and entitlements](/docs/billing-and-entitlements) for who is allowed to use a live service.
`),
};
