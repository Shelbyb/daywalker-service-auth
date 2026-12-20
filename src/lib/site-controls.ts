import { SiteBannerAudience } from "@prisma/client";
import prisma from "@/lib/prisma";
import { recordAudit } from "@/lib/audit";
import type { AuthContext } from "@/lib/auth";

export const FLAG_KEY_PATTERN = /^[a-z][a-z0-9_.-]{1,62}$/;
export const MAX_BANNER_LENGTH = 500;
export const BANNER_AUDIENCES: SiteBannerAudience[] = ["ALL", "AUTHENTICATED", "ANONYMOUS"];

export class ControlValidationError extends Error {}
export class ControlNotFoundError extends Error {}

export function parseAudience(value: string): SiteBannerAudience {
  const upper = value.toUpperCase() as SiteBannerAudience;
  if (!BANNER_AUDIENCES.includes(upper)) {
    throw new ControlValidationError("audience must be ALL, AUTHENTICATED or ANONYMOUS");
  }
  return upper;
}

export async function listFlags() {
  return prisma.featureFlag.findMany({ orderBy: { key: "asc" }, select: { key: true, enabled: true, description: true, updatedAt: true } });
}

export async function setFlag(
  key: string,
  input: { enabled: boolean; description?: string | null },
  auth: AuthContext,
  request?: Request
) {
  if (!FLAG_KEY_PATTERN.test(key)) {
    throw new ControlValidationError("Flag key must be 2–63 lowercase letters, digits, '.', '_' or '-', starting with a letter");
  }
  const before = await prisma.featureFlag.findUnique({ where: { key }, select: { enabled: true } });
  const flag = await prisma.featureFlag.upsert({
    where: { key },
    create: { key, enabled: input.enabled, description: input.description ?? null },
    update: { enabled: input.enabled, ...(input.description !== undefined ? { description: input.description } : {}) },
    select: { key: true, enabled: true, description: true, updatedAt: true },
  });
  await recordAudit({
    action: "feature_flag.update",
    targetType: "FeatureFlag",
    targetId: key,
    metadata: { enabled: input.enabled, previouslyEnabled: before?.enabled ?? null, created: before === null },
    auth,
    request,
  });
  return flag;
}

export async function listBanners() {
  const rows = await prisma.siteBanner.findMany();
  return BANNER_AUDIENCES.map((audience) => {
    const row = rows.find((r) => r.audience === audience);
    return { audience, message: row?.message ?? "", enabled: row?.enabled ?? false, updatedAt: row?.updatedAt ?? null };
  });
}

export async function setBanner(
  audienceInput: string,
  input: { enabled: boolean; message?: string },
  auth: AuthContext,
  request?: Request
) {
  const audience = parseAudience(audienceInput);
  const message = (input.message ?? "").trim();
  if (message.length > MAX_BANNER_LENGTH) {
    throw new ControlValidationError(`Banner message must be at most ${MAX_BANNER_LENGTH} characters`);
  }
  if (input.enabled && !message) {
    throw new ControlValidationError("A banner needs a message before it can be enabled");
  }
  const banner = await prisma.siteBanner.upsert({
    where: { audience },
    create: { audience, message, enabled: input.enabled },
    update: { message, enabled: input.enabled },
    select: { audience: true, message: true, enabled: true, updatedAt: true },
  });
  await recordAudit({
    action: "site_banner.update",
    targetType: "SiteBanner",
    targetId: audience,
    metadata: { enabled: input.enabled, messageLength: message.length },
    auth,
    request,
  });
  return banner;
}

/**
 * What a visitor sees: the enabled flags and the banners that apply to them. The ALL banner is
 * shown to everyone; AUTHENTICATED only when signed in; ANONYMOUS only when signed out.
 */
export async function getPublicSiteState(signedIn: boolean) {
  const [flags, banners] = await Promise.all([
    prisma.featureFlag.findMany({ where: { enabled: true }, select: { key: true } }),
    prisma.siteBanner.findMany({ where: { enabled: true, message: { not: "" } }, select: { audience: true, message: true } }),
  ]);
  const applies = (audience: SiteBannerAudience) =>
    audience === "ALL" || (audience === "AUTHENTICATED" ? signedIn : !signedIn);
  return {
    flags: Object.fromEntries(flags.map((f) => [f.key, true])),
    banners: banners.filter((b) => applies(b.audience)).map((b) => ({ audience: b.audience, message: b.message })),
  };
}
