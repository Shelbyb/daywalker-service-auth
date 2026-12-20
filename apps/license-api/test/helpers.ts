import crypto from "node:crypto";
import type { FastifyInstance } from "fastify";
import { loadConfig, type Config } from "../src/config";
import { createDb, type Db } from "../src/db/client";
import { runMigrations } from "../src/db/migrate";
import * as t from "../src/db/schema";
import { buildApp } from "../src/app";
import { newApiKey, newId, sha256 } from "../src/lib/crypto";
import { publicJwksFromConfig } from "../src/lib/signing";

export const TEST_DB =
  process.env.TEST_DATABASE_URL ?? "postgresql://postgres:postgrespassword@localhost:5432/license_api_test";

export interface Harness {
  app: FastifyInstance;
  db: Db;
  config: Config;
  /** Clock the service uses. Move it with advance(). */
  clock: { now: Date };
  advance(ms: number): void;
  reset(): Promise<void>;
  close(): Promise<void>;
}

export function makeConfig(): Config {
  const { privateKey } = crypto.generateKeyPairSync("ed25519");
  const privateJwk = privateKey.export({ format: "jwk" }) as Record<string, unknown>;
  return loadConfig({
    DATABASE_URL: TEST_DB,
    LICENSE_ISSUER: "https://license.example.com",
    ENTITLEMENT_SIGNING_KEYS: JSON.stringify([{ kid: "k1", status: "active", privateJwk }]),
    WEBHOOK_ENCRYPTION_KEY: crypto.randomBytes(32).toString("base64url"),
  });
}

const TABLES = [
  "accounts", "products", "api_keys", "signing_keys", "customers", "licenses", "license_keys", "devices",
  "refresh_tokens", "audit_events", "webhook_endpoints", "inbound_webhook_events", "webhook_deliveries",
];

/** Migrations applied once, then one app for the file. Call reset() before each test. */
export async function harness(): Promise<Harness> {
  await runMigrations(TEST_DB);
  const config = makeConfig();
  const db = createDb(TEST_DB);
  const clock = { now: new Date("2027-01-10T12:00:00Z") };
  const app = buildApp({ db, config, now: () => new Date(clock.now) });
  await app.ready();
  return {
    app,
    db,
    config,
    clock,
    advance(ms) {
      clock.now = new Date(clock.now.getTime() + ms);
    },
    async reset() {
      await db.pool.query(`TRUNCATE ${TABLES.join(", ")} RESTART IDENTITY CASCADE`);
      clock.now = new Date("2027-01-10T12:00:00Z");
    },
    async close() {
      await app.close();
      await db.pool.end();
    },
  };
}

export interface Seeded {
  accountId: string;
  productId: string;
  secret: string;
  publishable: string;
}

/** An account with one product and a secret and publishable key. Keys are created the way the CLI makes them. */
export async function seed(db: Db, name: string, channels: "web" | "desktop" | "both" = "both", opts: { seats?: number } = {}): Promise<Seeded> {
  const accountId = newId("acc");
  await db.insert(t.accounts).values({ id: accountId, name });
  const productId = newId("prd");
  await db.insert(t.products).values({ id: productId, accountId, name: `${name} app`, channels });
  const secret = newApiKey("secret");
  await db.insert(t.apiKeys).values({ id: newId("key"), accountId, kind: "secret", keyHash: sha256(secret), lastFour: secret.slice(-4) });
  const publishable = newApiKey("publishable");
  await db.insert(t.apiKeys).values({
    id: newId("key"),
    accountId,
    kind: "publishable",
    productId,
    keyHash: sha256(publishable),
    lastFour: publishable.slice(-4),
  });
  return { accountId, productId, secret, publishable };
}

export function bearer(token: string) {
  return { authorization: `Bearer ${token}` };
}

export function jwks(config: Config) {
  return publicJwksFromConfig(config);
}

export const ISO = (d: Date) => d.toISOString();
