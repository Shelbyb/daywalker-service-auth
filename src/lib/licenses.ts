import prisma from "@/lib/prisma";
import { issueLicenseToken, verifyLicenseToken, entitlementFor, type LicenseClaims, type LicenseType } from "@/lib/license-token";
import { licenseFeatureId } from "@/lib/license-features";

/**
 * Issuing and validating licenses against the database. The token proves the signature and the dates;
 * the database proves the license hasn't been revoked. See docs/licensing.md.
 */

export interface EntitlementInput {
  applicationId: string; // internal id
  expiresAt: Date;
  featureKeys: string[]; // identifiers from application_features, e.g. appname:premium:ai
}

/** Creates the license rows and returns a signed token for them. */
export async function issueLicense(input: {
  buyerId: string;
  type: LicenseType;
  entitlements: EntitlementInput[];
  maxDevices?: number | null;
  enforceLimits?: boolean;
  now?: Date;
}): Promise<{ licenseId: string; token: string }> {
  const now = input.now ?? new Date();
  const live = input.entitlements.filter((e) => e.expiresAt.getTime() > now.getTime());
  if (live.length === 0) throw new Error("every entitlement has already expired");

  const apps = await prisma.application.findMany({
    where: { id: { in: live.map((e) => e.applicationId) } },
    select: { id: true, uuid: true, name: true },
  });
  const byId = new Map(apps.map((a) => [a.id, a]));

  const license = await prisma.license.create({
    data: {
      buyerId: input.buyerId,
      type: input.type,
      maxDevices: input.maxDevices ?? null,
      enforceLimits: input.enforceLimits ?? false,
      entitlements: {
        create: live.map((e) => ({ applicationId: e.applicationId, expiresAt: e.expiresAt, featureKeys: e.featureKeys })),
      },
    },
    select: { id: true, uuid: true },
  });

  const claimApps = live.map((e) => {
    const app = byId.get(e.applicationId);
    if (!app) throw new Error("unknown application");
    return {
      id: app.uuid,
      name: app.name,
      exp: Math.floor(e.expiresAt.getTime() / 1000),
      features: e.featureKeys.map((k) => licenseFeatureId(app.uuid, k)),
    };
  });

  const token = await issueLicenseToken({
    licenseId: license.uuid,
    type: input.type,
    buyerId: input.buyerId,
    apps: claimApps,
    now,
  });
  return { licenseId: license.uuid, token };
}

export type ValidationResult =
  | { valid: true; licenseId: string; application: { id: string; exp: number; features: string[] } | null; feature: boolean | null }
  | { valid: false; reason: string };

/**
 * Pure decision used by the validate endpoint. `revoked` comes from the database; everything else from the token.
 */
export function decideLicense(input: {
  verified: { ok: true; claims: LicenseClaims } | { ok: false; reason: string };
  revoked: boolean;
  applicationUuid?: string;
  feature?: string;
  now?: Date;
}): ValidationResult {
  if (!input.verified.ok) return { valid: false, reason: input.verified.reason };
  if (input.revoked) return { valid: false, reason: "revoked" };
  const claims = input.verified.claims;
  const now = input.now ?? new Date();

  if (!input.applicationUuid) {
    const live = claims.apps.some((a) => a.exp > Math.floor(now.getTime() / 1000));
    if (!live) return { valid: false, reason: "expired" };
    return { valid: true, licenseId: String(claims.sub), application: null, feature: null };
  }

  const app = entitlementFor(claims, input.applicationUuid, now);
  if (!app) return { valid: false, reason: "no-entitlement" };
  const feature = input.feature ? app.features.includes(licenseFeatureId(input.applicationUuid, input.feature)) : null;
  return {
    valid: true,
    licenseId: String(claims.sub),
    application: { id: app.id, exp: app.exp, features: app.features },
    feature,
  };
}

/** Verifies the token, checks revocation in the database, and decides. */
export async function validateLicense(input: { token: string; applicationUuid?: string; feature?: string; now?: Date }) {
  const verified = await verifyLicenseToken(input.token, { now: input.now });
  if (!verified.ok) return decideLicense({ verified, revoked: false, now: input.now });
  const row = await prisma.license.findUnique({
    where: { uuid: String(verified.claims.sub) },
    select: { status: true },
  });
  const revoked = !row || row.status !== "ACTIVE";
  return decideLicense({ verified, revoked, applicationUuid: input.applicationUuid, feature: input.feature, now: input.now });
}

// ---------------------------------------------------------------------------
// Limits, refresh and devices
// ---------------------------------------------------------------------------

import crypto from "node:crypto";
import { siteUrl } from "@/lib/site-url";

export interface LicenseLimits {
  devices: { max: number | null; current: number; enforced: boolean };
}

export interface LimitsBlock {
  limits: LicenseLimits;
}

/** Every response for a license carries its current limit status, whether or not the limit is enforced. */
export async function limitsFor(licenseUuid: string): Promise<LicenseLimits | null> {
  const row = await prisma.license.findUnique({
    where: { uuid: licenseUuid },
    select: { maxDevices: true, enforceLimits: true, _count: { select: { devices: true } } },
  });
  if (!row) return null;
  return { devices: { max: row.maxDevices, current: row._count.devices, enforced: row.enforceLimits } };
}

export function hashDeviceId(deviceId: string): string {
  return crypto.createHash("sha256").update(deviceId).digest("hex");
}

export type LicenseLookup =
  | { ok: true; licenseId: string; licenseUuid: string; claims: import("@/lib/license-token").LicenseClaims }
  | { ok: false; status: number; error: string; message: string; reason?: string };

/**
 * Verifies a token for a bearer application: the signature and time must be good, the license must
 * still be ACTIVE, and the application must be in the license.
 */
export async function lookupLicenseForApp(token: string, applicationUuid: string): Promise<LicenseLookup> {
  const verified = await verifyLicenseToken(token);
  if (!verified.ok) {
    return { ok: false, status: 401, error: "invalid_license", message: "The license token is not valid", reason: verified.reason };
  }
  const licenseUuid = String(verified.claims.sub);
  const row = await prisma.license.findUnique({ where: { uuid: licenseUuid }, select: { id: true, status: true } });
  if (!row || row.status !== "ACTIVE") {
    return { ok: false, status: 403, error: "revoked", message: "This license has been revoked" };
  }
  if (!verified.claims.apps.some((a) => a.id === applicationUuid)) {
    return { ok: false, status: 403, error: "no_entitlement", message: "This license does not include this application" };
  }
  return { ok: true, licenseId: row.id, licenseUuid, claims: verified.claims };
}

/**
 * Issues a fresh token for an existing license from the database (its current expiries and features).
 * Used by the daily refresh. Expired entitlements are left out.
 */
export async function refreshLicense(input: { token: string; applicationUuid: string; now?: Date }) {
  const found = await lookupLicenseForApp(input.token, input.applicationUuid);
  if (!found.ok) return found;
  const now = input.now ?? new Date();

  const license = await prisma.license.findUnique({
    where: { id: found.licenseId },
    select: {
      uuid: true,
      buyerId: true,
      type: true,
      entitlements: {
        select: {
          expiresAt: true,
          featureKeys: true,
          application: { select: { id: true, uuid: true, name: true, status: true, disabledAt: true } },
        },
      },
    },
  });
  if (!license) return { ok: false as const, status: 404, error: "not_found", message: "License not found" };

  const live = license.entitlements.filter(
    (e) => e.expiresAt.getTime() > now.getTime() && e.application.status === "ACTIVE" && !e.application.disabledAt
  );
  const mine = live.find((e) => e.application.uuid === input.applicationUuid);
  if (!mine) {
    return { ok: false as const, status: 403, error: "no_entitlement", message: "This application's entitlement has ended or is disabled" };
  }
  const token = await issueLicenseToken({
    licenseId: license.uuid,
    type: license.type as LicenseType,
    buyerId: license.buyerId,
    apps: live.map((e) => ({
      id: e.application.uuid,
      name: e.application.name,
      exp: Math.floor(e.expiresAt.getTime() / 1000),
      features: e.featureKeys.map((k) => licenseFeatureId(e.application.uuid, k)),
    })),
    now,
  });
  return { ok: true as const, token, limits: (await limitsFor(license.uuid))! };
}

const actionUrls = (licenseUuid: string) => [
  { type: "renew", label: "Upgrade or renew", url: `${siteUrl()}/account/licenses/${licenseUuid}` },
  { type: "remove_device", label: "Remove a device", url: `${siteUrl()}/account/licenses/${licenseUuid}/devices` },
];

/** Activates a device on a license. Refused at the limit only when the license enforces it. */
export async function activateDevice(input: { token: string; applicationUuid: string; deviceId: string }) {
  const found = await lookupLicenseForApp(input.token, input.applicationUuid);
  if (!found.ok) return found;
  const deviceHash = hashDeviceId(input.deviceId);
  const license = await prisma.license.findUnique({
    where: { id: found.licenseId },
    select: { uuid: true, maxDevices: true, enforceLimits: true, _count: { select: { devices: true } } },
  });
  if (!license) return { ok: false as const, status: 404, error: "not_found", message: "License not found" };

  const existing = await prisma.licenseDevice.findUnique({
    where: { licenseId_deviceHash: { licenseId: found.licenseId, deviceHash } },
    select: { id: true },
  });
  if (existing) {
    await prisma.licenseDevice.update({ where: { id: existing.id }, data: { lastSeenAt: new Date() } });
  } else {
    if (license.enforceLimits && license.maxDevices !== null && license._count.devices >= license.maxDevices) {
      return {
        ok: false as const,
        status: 409,
        error: "device_limit_reached",
        message: "This license is already active on the maximum number of devices.",
        limits: await limitsFor(license.uuid),
        actions: actionUrls(license.uuid),
      };
    }
    await prisma.licenseDevice.create({ data: { licenseId: found.licenseId, deviceHash } });
  }
  return { ok: true as const, limits: (await limitsFor(license.uuid))! };
}

/** Removes a device from a license. Removing an unknown device is not an error. */
export async function deactivateDevice(input: { token: string; applicationUuid: string; deviceId: string }) {
  const found = await lookupLicenseForApp(input.token, input.applicationUuid);
  if (!found.ok) return found;
  await prisma.licenseDevice.deleteMany({
    where: { licenseId: found.licenseId, deviceHash: hashDeviceId(input.deviceId) },
  });
  return { ok: true as const, limits: (await limitsFor(found.licenseUuid))! };
}
