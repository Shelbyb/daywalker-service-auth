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
