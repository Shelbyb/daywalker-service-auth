# Changelog

All notable changes to this project are recorded here, one section per platform-revamp phase or merged pull request. Newest first.

## Phase 4, slice 1: platform fees and Stripe Connect checkout (PR #22)

- Added `src/config/fees.ts`, the single place platform fees are set (percent plus fixed cents).
- Added `buildSubscriptionCheckout()`: a pure builder for subscription Checkout sessions on the creator's connected account, using the configured application fee, annual pricing, and card-up-front trials.
- No schema changes and no network calls. Connect onboarding, webhooks, and payouts follow once Stripe keys are available.

## Phase 3: application signup links (PR #21)

- Added the `AppSubscription` model (one per user and application). Migration is additive.
- `POST /api/v1/auth/signup` accepts `applicationUuid`. Unknown, revoked, and planless applications return one generic error.
- Free default plans subscribe new accounts as `ACTIVE`; paid plans as `PENDING_PAYMENT` until billing confirms payment.
- Existing accounts never receive a subscription from a link.
- Known gap: user and subscription creation are not in one transaction yet.

## Phase 2: per-application plans, quotas and annual pricing (PR #21)

- Added the `AppPlan` model: monthly and annual prices in cents, trial days, monthly requests, requests per hour, monthly unique users (null means unlimited), and features.
- Pricing rules: free plans cannot carry an annual price or trial; annual cannot exceed twelve months at the monthly rate. Annual savings are shown only when they are a real discount.
- One default plan per application, enforced in a transaction. Archiving a plan clears its default flag.
- Added the pure `evaluateQuota()` helper. Enforcement in token validation comes in a later phase.

## Phase 1: applications, API keys and application-linked credentials (PR #19)

- Added the `Application` model (UUID v7 public id) and the `ApiKey` model. Keys store only a SHA-256 hash and a display prefix; the full key is shown once.
- `ClientCredential` gained a nullable `applicationId`. Legacy credentials are unchanged.
- Routes under `/api/v1/applications`: owner or admin only; others receive 404.

## Phase 0: consumer contract freeze (PR #19)

- Added golden tests pinning the validate error envelope, the JWKS shape, and the HKDF license key derivation.
- No runtime behavior changed.
