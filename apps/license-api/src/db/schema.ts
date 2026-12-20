import { sql } from "drizzle-orm";
import { boolean, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";

/** Every table has a prefixed text id (acc_, key_, prd_, cus_, lic_, dev_, rft_, ...). Secrets are stored as hashes. */

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

export const accounts = pgTable("accounts", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  createdAt: ts("created_at").notNull().default(sql`now()`),
});

export const products = pgTable(
  "products",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull().references(() => accounts.id),
    name: text("name").notNull(),
    channels: text("channels").notNull(), // web | desktop | both
    desktopEntitlementTtl: integer("desktop_entitlement_ttl").notNull().default(86400),
    webEntitlementTtl: integer("web_entitlement_ttl").notNull().default(900),
    pastDueGrace: integer("past_due_grace").notNull().default(259200),
    createdAt: ts("created_at").notNull().default(sql`now()`),
  },
  (t) => [index("products_account_idx").on(t.accountId)]
);

export const apiKeys = pgTable(
  "api_keys",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull().references(() => accounts.id),
    kind: text("kind").notNull(), // secret | publishable
    productId: text("product_id").references(() => products.id),
    keyHash: text("key_hash").notNull(),
    lastFour: text("last_four").notNull(),
    revokedAt: ts("revoked_at"),
    createdAt: ts("created_at").notNull().default(sql`now()`),
  },
  (t) => [uniqueIndex("api_keys_hash_idx").on(t.keyHash)]
);

export const signingKeys = pgTable(
  "signing_keys",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull().references(() => accounts.id),
    kid: text("kid").notNull(),
    publicJwk: jsonb("public_jwk").notNull(),
    status: text("status").notNull(), // active | verify-only
    createdAt: ts("created_at").notNull().default(sql`now()`),
  },
  (t) => [uniqueIndex("signing_keys_kid_idx").on(t.kid)]
);

export const customers = pgTable(
  "customers",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull().references(() => accounts.id),
    externalId: text("external_id").notNull(),
    email: text("email"),
    createdAt: ts("created_at").notNull().default(sql`now()`),
  },
  (t) => [uniqueIndex("customers_external_idx").on(t.accountId, t.externalId)]
);

export const licenses = pgTable(
  "licenses",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull().references(() => accounts.id),
    productId: text("product_id").notNull().references(() => products.id),
    customerId: text("customer_id").notNull().references(() => customers.id),
    externalSubscriptionId: text("external_subscription_id"),
    plan: text("plan").notNull(),
    features: text("features").array().notNull().default(sql`'{}'::text[]`),
    seats: integer("seats").notNull(),
    status: text("status").notNull(), // active | past_due | canceled | revoked
    currentPeriodEnd: ts("current_period_end").notNull(),
    entitlementEpoch: integer("entitlement_epoch").notNull().default(1),
    createdAt: ts("created_at").notNull().default(sql`now()`),
    updatedAt: ts("updated_at").notNull().default(sql`now()`),
  },
  (t) => [uniqueIndex("licenses_product_customer_idx").on(t.accountId, t.productId, t.customerId)]
);

export const licenseKeys = pgTable(
  "license_keys",
  {
    id: text("id").primaryKey(),
    licenseId: text("license_id").notNull().references(() => licenses.id),
    keyHash: text("key_hash").notNull(),
    lastFour: text("last_four").notNull(),
    revokedAt: ts("revoked_at"),
    createdAt: ts("created_at").notNull().default(sql`now()`),
  },
  (t) => [uniqueIndex("license_keys_hash_idx").on(t.keyHash)]
);

export const devices = pgTable(
  "devices",
  {
    id: text("id").primaryKey(),
    licenseId: text("license_id").notNull().references(() => licenses.id),
    installId: text("install_id").notNull(),
    label: text("label"),
    platform: text("platform"),
    appVersion: text("app_version"),
    status: text("status").notNull(), // active | deactivated
    lastSeenAt: ts("last_seen_at").notNull().default(sql`now()`),
    createdAt: ts("created_at").notNull().default(sql`now()`),
  },
  (t) => [uniqueIndex("devices_install_idx").on(t.licenseId, t.installId)]
);

export const refreshTokens = pgTable(
  "refresh_tokens",
  {
    id: text("id").primaryKey(), // rft_<id>, the part before the dot
    licenseId: text("license_id").notNull().references(() => licenses.id),
    deviceId: text("device_id").notNull().references(() => devices.id),
    familyId: text("family_id").notNull(),
    tokenHash: text("token_hash").notNull(),
    expiresAt: ts("expires_at").notNull(),
    revokedAt: ts("revoked_at"),
    replacedBy: text("replaced_by"),
    createdAt: ts("created_at").notNull().default(sql`now()`),
  },
  (t) => [index("refresh_tokens_family_idx").on(t.familyId), index("refresh_tokens_license_idx").on(t.licenseId)]
);

export const auditEvents = pgTable(
  "audit_events",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull().references(() => accounts.id),
    licenseId: text("license_id"),
    deviceId: text("device_id"),
    type: text("type").notNull(),
    ip: text("ip"),
    metadata: jsonb("metadata").notNull().default(sql`'{}'::jsonb`),
    createdAt: ts("created_at").notNull().default(sql`now()`),
  },
  (t) => [index("audit_account_idx").on(t.accountId, t.createdAt)]
);

export const webhookEndpoints = pgTable("webhook_endpoints", {
  id: text("id").primaryKey(), // whe_
  accountId: text("account_id").notNull().references(() => accounts.id),
  url: text("url").notNull(),
  /** AES-256-GCM encrypted with WEBHOOK_ENCRYPTION_KEY. HMAC needs the raw secret, so a hash can't be used. */
  secretEnc: text("secret_enc").notNull(),
  active: boolean("active").notNull().default(true),
  createdAt: ts("created_at").notNull().default(sql`now()`),
});

/** Inbound vendor webhooks: one row per event so replays are no-ops. */
export const inboundWebhookEvents = pgTable(
  "inbound_webhook_events",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull().references(() => accounts.id),
    eventId: text("event_id").notNull(),
    receivedAt: ts("received_at").notNull().default(sql`now()`),
  },
  (t) => [uniqueIndex("inbound_event_idx").on(t.accountId, t.eventId)]
);

/** Outbound webhook deliveries. Retries reuse the same event id. */
export const webhookDeliveries = pgTable(
  "webhook_deliveries",
  {
    id: text("id").primaryKey(),
    endpointId: text("endpoint_id").notNull().references(() => webhookEndpoints.id),
    eventId: text("event_id").notNull(),
    type: text("type").notNull(),
    payload: jsonb("payload").notNull(),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: ts("next_attempt_at").notNull().default(sql`now()`),
    deliveredAt: ts("delivered_at"),
    lastError: text("last_error"),
    createdAt: ts("created_at").notNull().default(sql`now()`),
  },
  (t) => [index("webhook_deliveries_due_idx").on(t.deliveredAt, t.nextAttemptAt)]
);

