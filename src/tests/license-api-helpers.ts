import crypto from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import prisma from "../lib/prisma";
import type { LicenseConfig } from "../lib/license/config";
import { handleLicenseRequest, resetLicenseRateLimits } from "../lib/license/router";
import { keyedHash, newApiKey, newId } from "../lib/license/crypto";
import { publicJwksFromConfig } from "../lib/license/signing";

export interface InjectOptions {
  method?: string;
  url: string;
  headers?: Record<string, string>;
  payload?: unknown;
}

export interface Injected {
  statusCode: number;
  body: string;
  json(): any;
}

/** Calls the license router in-process, with the same shape the tests used with the former Fastify app. */
export interface Injector {
  inject(opts: InjectOptions): Promise<Injected>;
}

export interface Harness {
  app: Injector;
  db: PrismaClient;
  config: LicenseConfig;
  /** Clock the service uses. Move it with advance(). */
  clock: { now: Date };
  advance(ms: number): void;
  reset(): Promise<void>;
  close(): Promise<void>;
}

/** The pepper every test config and seeded key uses. */
export const TEST_PEPPER = Buffer.from("test-pepper-test-pepper-test-pepp", "utf8").subarray(0, 32);

export function makeConfig(): LicenseConfig {
  const { privateKey } = crypto.generateKeyPairSync("ed25519");
  const privateJwk = privateKey.export({ format: "jwk" }) as Record<string, unknown>;
  return {
    issuer: "https://license.example.com",
    signingKeys: [{ kid: "k1", status: "active", privateJwk }],
    webhookEncryptionKey: crypto.randomBytes(32),
    keyPepper: TEST_PEPPER,
    refreshTtlSeconds: 30 * 24 * 60 * 60,
    webhookTolerance: 300,
  };
}

/** Tables the license service owns, in the form Postgres knows them. */
const TABLES = [
  "license_accounts", "license_products", "license_api_keys", "license_customers", "licenses", "license_keys",
  "license_devices", "license_refresh_tokens", "license_audit_events", "license_webhook_endpoints",
  "license_inbound_webhook_events", "license_webhook_deliveries",
];

/** One app and clock per test file. Call reset() before each test. */
export async function harness(): Promise<Harness> {
  const config = makeConfig();
  const db = prisma;
  const clock = { now: new Date("2027-01-10T12:00:00Z") };
  const deps = { db, config, now: () => new Date(clock.now) };
  const app: Injector = {
    async inject({ method = "GET", url, headers = {}, payload }) {
      const init: RequestInit = { method, headers: { ...headers } };
      if (payload !== undefined) {
        (init.headers as Record<string, string>)["content-type"] = "application/json";
        init.body = typeof payload === "string" ? payload : JSON.stringify(payload);
      }
      const res = await handleLicenseRequest(new Request(`http://license.test${url}`, init), deps);
      const text = await res.text();
      return { statusCode: res.status, body: text, json: () => JSON.parse(text) };
    },
  };
  return {
    app,
    db,
    config,
    clock,
    advance(ms) {
      clock.now = new Date(clock.now.getTime() + ms);
    },
    async reset() {
      await db.$executeRawUnsafe(`TRUNCATE ${TABLES.map((t) => `"${t}"`).join(", ")} RESTART IDENTITY CASCADE`);
      clock.now = new Date("2027-01-10T12:00:00Z");
      resetLicenseRateLimits();
    },
    async close() {
      await db.$disconnect();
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
export async function seed(name: string, channels: "web" | "desktop" | "both" = "both"): Promise<Seeded> {
  const accountId = newId("acc");
  await prisma.licenseAccount.create({ data: { id: accountId, name } });
  const productId = newId("prd");
  await prisma.licenseProduct.create({ data: { id: productId, accountId, name: `${name} app`, channels } });
  const secret = newApiKey("secret");
  await prisma.licenseApiKey.create({ data: { id: newId("key"), accountId, kind: "secret", keyHash: keyedHash(TEST_PEPPER, secret), lastFour: secret.slice(-4) } });
  const publishable = newApiKey("publishable");
  await prisma.licenseApiKey.create({
    data: { id: newId("key"), accountId, kind: "publishable", productId, keyHash: keyedHash(TEST_PEPPER, publishable), lastFour: publishable.slice(-4) },
  });
  return { accountId, productId, secret, publishable };
}

export function bearer(token: string) {
  return { authorization: `Bearer ${token}` };
}

export function jwks(config: LicenseConfig) {
  return publicJwksFromConfig(config);
}

export const ISO = (d: Date) => d.toISOString();
