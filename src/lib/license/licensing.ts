import crypto from "node:crypto";
import type { License, LicenseCustomer, LicenseProduct, Prisma, PrismaClient } from "@prisma/client";
import { verify, type EntitlementClaims, type LicenseStatus } from "@daywalker/license-tokens";
import type { LicenseConfig } from "./config";
import { ApiError } from "./errors";
import { digestsEqual, keyedHash, newId, newLicenseKey, normalizeLicenseKey, sha256 } from "./crypto";
import { signEntitlement, publicJwksFromConfig } from "./signing";
import { publishEvent } from "./webhooks";

export type Channel = "web" | "desktop";

export interface Ctx {
  db: PrismaClient;
  config: LicenseConfig;
  now: () => Date;
  ip: string | null;
}

const secs = (d: Date) => Math.floor(d.getTime() / 1000);

/**
 * A license is usable when it is active, or past_due inside the grace period after its period end.
 * canceled and revoked are never usable.
 */
export function stateOf(license: License, product: LicenseProduct, now: Date): "ok" | "inactive" {
  if (license.status === "active") return "ok";
  if (license.status === "past_due") {
    const graceEnd = license.currentPeriodEnd.getTime() + product.pastDueGrace * 1000;
    return now.getTime() < graceEnd ? "ok" : "inactive";
  }
  return "inactive";
}

function assertChannel(product: LicenseProduct, channel: Channel) {
  if (product.channels !== "both" && product.channels !== channel) {
    throw new ApiError("bad_request", `this product has no ${channel} channel`);
  }
}

function inactiveError(license: License) {
  return new ApiError("license_inactive", "license is not active", {
    status: license.status,
    current_period_end: license.currentPeriodEnd.toISOString(),
  });
}

export function licenseSummary(license: License) {
  return {
    id: license.id,
    plan: license.plan,
    features: license.features,
    status: license.status,
    current_period_end: license.currentPeriodEnd.toISOString(),
    epoch: license.entitlementEpoch,
  };
}

async function activeDevices(db: PrismaClient, licenseId: string) {
  const rows = await db.licenseDevice.findMany({
    where: { licenseId, status: "active" },
    select: { id: true, label: true, lastSeenAt: true },
  });
  return rows.map((r) => ({ id: r.id, label: r.label, last_seen_at: r.lastSeenAt }));
}

/** Writes an audit row. */
export async function audit(
  ctx: Ctx,
  input: { accountId: string; licenseId?: string; deviceId?: string; type: string; metadata?: Record<string, unknown> }
) {
  // Written to the platform audit log (action "license.<type>"), so the admin audit view has one source.
  await ctx.db.auditLog.create({
    data: {
      actorType: "SYSTEM",
      action: `license.${input.type}`,
      targetType: input.licenseId ? "LICENSE" : "LICENSE_ACCOUNT",
      targetId: input.licenseId ?? input.accountId,
      metadata: { accountId: input.accountId, licenseId: input.licenseId ?? null, deviceId: input.deviceId ?? null, ...(input.metadata ?? {}) } as Prisma.InputJsonValue,
      ipAddress: ctx.ip ?? null,
    },
  });
}

/** Token for a web check or a desktop activation. `dev` is set only for desktop tokens. */
export async function issueEntitlement(ctx: Ctx, license: License, product: LicenseProduct, channel: Channel, deviceId?: string): Promise<string> {
  const ttl = channel === "web" ? product.webEntitlementTtl : product.desktopEntitlementTtl;
  const now = secs(ctx.now());
  const claims = {
    iss: ctx.config.issuer,
    aud: product.id,
    sub: license.customerId,
    lic: license.id,
    plan: license.plan,
    features: license.features,
    epoch: license.entitlementEpoch,
    iat: now,
    nbf: now,
    exp: now + ttl,
    jti: newId("ent"),
    ...(channel === "desktop" && deviceId ? { dev: deviceId } : {}),
  } as EntitlementClaims;
  return signEntitlement(ctx.config, claims);
}

// ---------------------------------------------------------------------------
// Vendor writes (secret key)
// ---------------------------------------------------------------------------

export async function upsertCustomer(ctx: Ctx, accountId: string, externalId: string, email?: string | null): Promise<LicenseCustomer> {
  return ctx.db.licenseCustomer.upsert({
    where: { accountId_externalId: { accountId, externalId } },
    create: { id: newId("cus"), accountId, externalId, email: email ?? null },
    update: email === undefined ? {} : { email: email ?? null },
  });
}

export interface LicenseInput {
  product_id: string;
  external_customer_id: string;
  external_subscription_id?: string | null;
  plan: string;
  features: string[];
  seats: number;
  status: LicenseStatus;
  current_period_end: string;
}

const LICENSE_STATUSES: LicenseStatus[] = ["active", "past_due", "canceled", "revoked"];

/**
 * Upserts a license by (account, product, customer). A renewal changes the period end and leaves the
 * epoch alone. Canceled or revoked bumps the epoch and kills refresh tokens. Revoked also deactivates devices.
 */
export async function upsertLicense(ctx: Ctx, accountId: string, input: LicenseInput): Promise<License> {
  if (!LICENSE_STATUSES.includes(input.status)) throw new ApiError("bad_request", "status is not valid");
  const product = await ctx.db.licenseProduct.findFirst({ where: { id: input.product_id, accountId } });
  if (!product) throw new ApiError("not_found", "product not found");
  const periodEnd = new Date(input.current_period_end);
  if (Number.isNaN(periodEnd.getTime())) throw new ApiError("bad_request", "current_period_end must be a timestamp");

  const customer = await upsertCustomer(ctx, accountId, input.external_customer_id);
  const existing = await ctx.db.license.findFirst({ where: { accountId, productId: product.id, customerId: customer.id } });
  const killing = input.status === "canceled" || input.status === "revoked";

  const row = await ctx.db.$transaction(async (tx) => {
    const values = {
      plan: input.plan,
      features: input.features,
      seats: input.seats,
      status: input.status,
      currentPeriodEnd: periodEnd,
      externalSubscriptionId: input.external_subscription_id ?? null,
    };
    let license = existing
      ? await tx.license.update({ where: { id: existing.id }, data: values })
      : await tx.license.create({ data: { id: newId("lic"), accountId, productId: product.id, customerId: customer.id, ...values } });
    if (killing) {
      license = await tx.license.update({ where: { id: license.id }, data: { entitlementEpoch: { increment: 1 } } });
      await tx.licenseRefreshToken.updateMany({ where: { licenseId: license.id, revokedAt: null }, data: { revokedAt: ctx.now() } });
    }
    if (input.status === "revoked") {
      await tx.licenseDevice.updateMany({ where: { licenseId: license.id, status: "active" }, data: { status: "deactivated" } });
    }
    return license;
  });

  await audit(ctx, {
    accountId,
    licenseId: row.id,
    type: existing ? "license.updated" : "license.created",
    metadata: { status: row.status, plan: row.plan },
  });
  await publishEvent(ctx, accountId, killing ? "license.revoked" : "license.updated", {
    license: licenseSummary(row),
    customer_id: customer.id,
  });
  return row;
}

async function ownLicense(ctx: Ctx, accountId: string, licenseId: string): Promise<License> {
  const row = await ctx.db.license.findFirst({ where: { id: licenseId, accountId } });
  if (!row) throw new ApiError("not_found", "license not found");
  return row;
}

/** Creates a desktop activation key. The plaintext is returned once. */
export async function createLicenseKey(ctx: Ctx, accountId: string, licenseId: string) {
  await ownLicense(ctx, accountId, licenseId);
  const key = newLicenseKey();
  const row = await ctx.db.licenseKey.create({
    data: { id: newId("lk"), licenseId, keyHash: keyedHash(ctx.config.keyPepper, normalizeLicenseKey(key)), lastFour: key.slice(-4) },
  });
  await audit(ctx, { accountId, licenseId, type: "license_key.created" });
  return { id: row.id, license_key: key, last_four: row.lastFour };
}

/** Revokes the license: epoch bump, refresh tokens killed, devices deactivated. */
export async function revokeLicense(ctx: Ctx, accountId: string, licenseId: string) {
  const license = await ownLicense(ctx, accountId, licenseId);
  const customer = await ctx.db.licenseCustomer.findUniqueOrThrow({ where: { id: license.customerId } });
  const row = await upsertLicense(ctx, accountId, {
    product_id: license.productId,
    external_customer_id: customer.externalId,
    external_subscription_id: license.externalSubscriptionId,
    plan: license.plan,
    features: license.features,
    seats: license.seats,
    status: "revoked",
    current_period_end: license.currentPeriodEnd.toISOString(),
  });
  return licenseSummary(row);
}

/** Epoch bump and refresh-token revocation, without changing the subscription status. */
export async function logoutEverywhere(ctx: Ctx, accountId: string, licenseId: string) {
  await ownLicense(ctx, accountId, licenseId);
  const now = ctx.now();
  const row = await ctx.db.$transaction(async (tx) => {
    await tx.licenseRefreshToken.updateMany({ where: { licenseId, revokedAt: null }, data: { revokedAt: now } });
    return tx.license.update({ where: { id: licenseId }, data: { entitlementEpoch: { increment: 1 } } });
  });
  await audit(ctx, { accountId, licenseId, type: "license.logout_everywhere" });
  return licenseSummary(row);
}

/** Deactivates one seat and revokes that device's refresh tokens. */
export async function deactivateDevice(ctx: Ctx, accountId: string, deviceId: string) {
  const device = await ctx.db.licenseDevice.findUnique({ where: { id: deviceId } });
  if (!device) throw new ApiError("not_found", "device not found");
  await ownLicense(ctx, accountId, device.licenseId);
  await ctx.db.$transaction(async (tx) => {
    await tx.licenseDevice.update({ where: { id: deviceId }, data: { status: "deactivated" } });
    await tx.licenseRefreshToken.updateMany({ where: { deviceId, revokedAt: null }, data: { revokedAt: ctx.now() } });
  });
  await audit(ctx, { accountId, licenseId: device.licenseId, deviceId, type: "device.deactivated" });
  await publishEvent(ctx, accountId, "device.deactivated", { device_id: deviceId, license_id: device.licenseId });
  return { id: deviceId, status: "deactivated" as const };
}

// ---------------------------------------------------------------------------
// Web check (secret key)
// ---------------------------------------------------------------------------

export async function checkEntitlement(ctx: Ctx, accountId: string, input: { product_id: string; external_customer_id: string; feature?: string }) {
  const product = await ctx.db.licenseProduct.findFirst({ where: { id: input.product_id, accountId } });
  if (!product) throw new ApiError("not_found", "product not found");
  assertChannel(product, "web");
  const customer = await ctx.db.licenseCustomer.findFirst({ where: { accountId, externalId: input.external_customer_id } });
  const license = customer
    ? await ctx.db.license.findFirst({ where: { productId: product.id, customerId: customer.id } })
    : null;
  if (!license) throw new ApiError("not_found", "no license for this customer and product");
  if (stateOf(license, product, ctx.now()) === "inactive") throw inactiveError(license);
  if (input.feature !== undefined && !license.features.includes(input.feature)) {
    throw new ApiError("feature_not_entitled", "the license does not include this feature");
  }
  return {
    license: licenseSummary(license),
    entitlement: await issueEntitlement(ctx, license, product, "web"),
  };
}

// ---------------------------------------------------------------------------
// Desktop (publishable key, then refresh token)
// ---------------------------------------------------------------------------

export async function activateDesktop(
  ctx: Ctx,
  auth: { productId: string; accountId: string },
  input: { license_key: string; install_id: string; label?: string | null; app_version?: string | null; platform?: string | null }
) {
  const product = await ctx.db.licenseProduct.findUnique({ where: { id: auth.productId } });
  if (!product) throw new ApiError("unauthenticated", "publishable key has no product");
  assertChannel(product, "desktop");

  const key = await ctx.db.licenseKey.findFirst({
    where: { keyHash: keyedHash(ctx.config.keyPepper, normalizeLicenseKey(input.license_key)), revokedAt: null },
    include: { license: true },
  });
  const license = key?.license;
  if (!license || license.productId !== product.id || license.accountId !== auth.accountId) {
    throw new ApiError("invalid_license_key", "license key is not valid for this product");
  }
  if (stateOf(license, product, ctx.now()) === "inactive") throw inactiveError(license);

  const existing = await ctx.db.licenseDevice.findFirst({ where: { licenseId: license.id, installId: input.install_id } });
  const now = ctx.now();

  // A new seat, or a deactivated seat coming back, needs room under the cap. Same active install is idempotent.
  if (!existing || existing.status !== "active") {
    const active = await activeDevices(ctx.db, license.id);
    if (active.length >= license.seats) {
      throw new ApiError("seat_limit", "all seats are in use", {
        seats_used: active.length,
        seats_allowed: license.seats,
        devices: active,
      });
    }
  }

  const device = await ctx.db.$transaction(async (tx) => {
    if (existing) {
      return tx.licenseDevice.update({
        where: { id: existing.id },
        data: {
          status: "active",
          lastSeenAt: now,
          appVersion: input.app_version ?? existing.appVersion,
          label: input.label ?? existing.label,
        },
      });
    }
    return tx.licenseDevice.create({
      data: {
        id: newId("dev"),
        licenseId: license.id,
        installId: input.install_id,
        label: input.label ?? null,
        platform: input.platform ?? null,
        appVersion: input.app_version ?? null,
        status: "active",
        lastSeenAt: now,
      },
    });
  });

  const familyId = existing ? await familyOf(ctx, device.id) : newId("fam");
  const refreshToken = await createRefreshToken(ctx, license.id, device.id, familyId);
  if (existing) {
    // Re-activation rotates: older tokens of this device are replaced. The new token is excluded, or it would
    // be revoked along with them.
    await ctx.db.licenseRefreshToken.updateMany({
      where: { deviceId: device.id, revokedAt: null, id: { not: refreshToken.split(".")[0] } },
      data: { revokedAt: now, replacedBy: refreshToken.split(".")[0] },
    });
  }
  const entitlement = await issueEntitlement(ctx, license, product, "desktop", device.id);
  await audit(ctx, { accountId: auth.accountId, licenseId: license.id, deviceId: device.id, type: "device.activated" });
  await publishEvent(ctx, auth.accountId, "device.activated", { device_id: device.id, license_id: license.id });
  return {
    device_id: device.id,
    refresh_token: refreshToken,
    entitlement,
    seats_used: (await activeDevices(ctx.db, license.id)).length,
    seats_allowed: license.seats,
  };
}

async function familyOf(ctx: Ctx, deviceId: string): Promise<string> {
  const latest = await ctx.db.licenseRefreshToken.findFirst({ where: { deviceId }, orderBy: { createdAt: "desc" } });
  return latest?.familyId ?? newId("fam");
}

/** Opaque refresh token: rft_<id>.<32 random bytes base64url>. Only its SHA-256 is stored. */
async function createRefreshToken(ctx: Ctx, licenseId: string, deviceId: string, familyId: string): Promise<string> {
  const id = newId("rft");
  const token = `${id}.${randomToken()}`;
  await ctx.db.licenseRefreshToken.create({
    data: {
      id,
      licenseId,
      deviceId,
      familyId,
      tokenHash: refreshTokenHash(ctx.config.keyPepper, token),
      expiresAt: new Date(ctx.now().getTime() + ctx.config.refreshTtlSeconds * 1000),
    },
  });
  return token;
}

const randomToken = () => crypto.randomBytes(32).toString("base64url");

/**
 * Refresh tokens are stored as an HMAC under the license pepper, so a database copy alone cannot be checked
 * offline. Rows written before this change hold an unkeyed SHA-256. They are still accepted and are replaced
 * when the token rotates. They expire within the refresh TTL, after which the unkeyed path is unused.
 */
const refreshTokenHash = (pepper: Buffer, token: string) => keyedHash(pepper, token);

function refreshTokenMatches(pepper: Buffer, stored: string, token: string) {
  return digestsEqual(refreshTokenHash(pepper, token), stored) || digestsEqual(sha256(token), stored);
}

const REFRESH_RE = /^(rft_[a-z0-9]{16})\.([A-Za-z0-9_-]{43})$/;

async function killFamilyAndDeactivate(ctx: Ctx, row: { id: string; familyId: string; deviceId: string; licenseId: string }, reason: "refresh_reused" | "device_mismatch") {
  const now = ctx.now();
  await ctx.db.$transaction(async (tx) => {
    await tx.licenseRefreshToken.updateMany({ where: { familyId: row.familyId, revokedAt: null }, data: { revokedAt: now } });
    await tx.licenseDevice.update({ where: { id: row.deviceId }, data: { status: "deactivated" } });
  });
  const license = await ctx.db.license.findUnique({ where: { id: row.licenseId } });
  if (!license) return;
  await audit(ctx, {
    accountId: license.accountId,
    licenseId: license.id,
    deviceId: row.deviceId,
    type: reason === "refresh_reused" ? "refresh.reused" : "device.mismatch",
  });
  if (reason === "refresh_reused") {
    await publishEvent(ctx, license.accountId, "refresh.reused", { license_id: license.id, device_id: row.deviceId });
  }
}

/**
 * Rotates the refresh token and issues a fresh desktop entitlement from the current license row.
 * A revoked token kills its family (refresh_reused). A different install kills the family and deactivates the device.
 */
export async function refreshDesktop(ctx: Ctx, input: { refresh_token: string; device_id: string; install_id: string; app_version?: string | null }) {
  const m = REFRESH_RE.exec(input.refresh_token);
  if (!m) throw new ApiError("invalid_token", "refresh token is not valid");
  const row = await ctx.db.licenseRefreshToken.findUnique({ where: { id: m[1] } });
  if (!row || !refreshTokenMatches(ctx.config.keyPepper, row.tokenHash, input.refresh_token)) {
    throw new ApiError("invalid_token", "refresh token is not valid");
  }
  if (row.revokedAt && row.replacedBy === null) {
    // Revoked by the vendor (revoke or logout-everywhere), not by rotation. Tell the client why it stopped.
    const lic = await ctx.db.license.findUnique({ where: { id: row.licenseId } });
    const prod = lic ? await ctx.db.licenseProduct.findUnique({ where: { id: lic.productId } }) : null;
    if (lic && prod && stateOf(lic, prod, ctx.now()) === "inactive") throw inactiveError(lic);
    throw new ApiError("invalid_token", "this session was signed out; activate again");
  }
  if (row.revokedAt) {
    await killFamilyAndDeactivate(ctx, row, "refresh_reused");
    throw new ApiError("refresh_reused", "this refresh token was already used; sign in again");
  }
  if (row.expiresAt.getTime() <= ctx.now().getTime()) throw new ApiError("invalid_token", "refresh token has expired");

  const device = await ctx.db.licenseDevice.findUnique({ where: { id: row.deviceId } });
  if (!device || device.id !== input.device_id || device.installId !== input.install_id) {
    await killFamilyAndDeactivate(ctx, row, "device_mismatch");
    throw new ApiError("device_mismatch", "this token belongs to a different installation");
  }
  if (device.status !== "active") throw new ApiError("invalid_token", "this device is no longer active");

  const license = await ctx.db.license.findUnique({ where: { id: row.licenseId } });
  const product = license ? await ctx.db.licenseProduct.findUnique({ where: { id: license.productId } }) : null;
  if (!license || !product) throw new ApiError("invalid_token", "refresh token is not valid");
  if (stateOf(license, product, ctx.now()) === "inactive") throw inactiveError(license);

  // Rotate atomically: only one request can claim this row, so a racing second use is refresh_reused.
  const now = ctx.now();
  const newTokenId = newId("rft");
  const newToken = `${newTokenId}.${randomToken()}`;
  const rotated = await ctx.db.$transaction(async (tx) => {
    const claimed = await tx.licenseRefreshToken.updateMany({
      where: { id: row.id, revokedAt: null },
      data: { revokedAt: now, replacedBy: newTokenId },
    });
    if (claimed.count === 0) return false;
    await tx.licenseRefreshToken.create({
      data: {
        id: newTokenId,
        licenseId: row.licenseId,
        deviceId: row.deviceId,
        familyId: row.familyId,
        tokenHash: refreshTokenHash(ctx.config.keyPepper, newToken),
        expiresAt: new Date(now.getTime() + ctx.config.refreshTtlSeconds * 1000),
      },
    });
    await tx.licenseDevice.update({
      where: { id: row.deviceId },
      data: { lastSeenAt: now, appVersion: input.app_version ?? device.appVersion },
    });
    return true;
  });
  if (!rotated) {
    await killFamilyAndDeactivate(ctx, row, "refresh_reused");
    throw new ApiError("refresh_reused", "this refresh token was already used; sign in again");
  }

  return {
    device_id: device.id,
    refresh_token: newToken,
    entitlement: await issueEntitlement(ctx, license, product, "desktop", device.id),
  };
}

// ---------------------------------------------------------------------------
// Introspection (secret key)
// ---------------------------------------------------------------------------

export async function introspect(ctx: Ctx, accountId: string, entitlement: string) {
  const audience = unverifiedClaim(entitlement, "aud");
  if (typeof audience !== "string") throw new ApiError("invalid_token", "entitlement is not valid");
  const product = await ctx.db.licenseProduct.findFirst({ where: { id: audience, accountId } });
  if (!product) throw new ApiError("invalid_token", "entitlement is not valid");

  const result = await verify(entitlement, {
    jwks: publicJwksFromConfig(ctx.config),
    issuer: ctx.config.issuer,
    audience: product.id,
    now: ctx.now(),
  });
  if (!result.ok) {
    if (result.reason === "expired") throw new ApiError("invalid_token", "entitlement has expired");
    throw new ApiError("invalid_token", "entitlement is not valid", { reason: result.reason });
  }
  const claims = result.claims;
  const license = await ctx.db.license.findFirst({ where: { id: claims.lic, accountId } });
  if (!license) throw new ApiError("invalid_token", "entitlement is not valid");
  if (stateOf(license, product, ctx.now()) === "inactive") throw inactiveError(license);
  if (claims.epoch < license.entitlementEpoch) throw new ApiError("epoch_stale", "this entitlement was superseded");
  if (claims.dev) {
    const device = await ctx.db.licenseDevice.findFirst({ where: { id: claims.dev, licenseId: license.id } });
    if (!device || device.status !== "active") throw new ApiError("invalid_token", "this device is no longer active");
  }
  return { license: licenseSummary(license), ...(claims.dev ? { device_id: claims.dev } : {}) };
}

/** Reads one claim without verifying. Only used to pick which product's key set to check against. */
function unverifiedClaim(token: string, name: string): unknown {
  try {
    const part = token.split(".")[1];
    const payload = part ? (JSON.parse(Buffer.from(part, "base64url").toString("utf8")) as Record<string, unknown>) : null;
    return payload?.[name];
  } catch {
    return undefined;
  }
}

