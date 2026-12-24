import prisma from "@/lib/prisma";
import { normalizeBranding } from "@/lib/storefront";
import { validateFeatures, type FeatureInput } from "@/lib/features";
import { resolveStylePreset, type StylePreset } from "@/lib/storefront-presets";

export type DraftFeature = FeatureInput;

export interface StorefrontDraftData {
  displayName: string;
  primaryColor: string | null;
  accentColor: string | null;
  logoUrl: string | null;
  logoBlurDataUrl: string | null;
  stylePreset: StylePreset;
  features: DraftFeature[];
}

type DraftRow = {
  displayName: string;
  primaryColor: string | null;
  accentColor: string | null;
  logoUrl: string | null;
  logoBlurDataUrl: string | null;
  stylePreset: string | null;
  features: unknown;
};

function fromRow(row: DraftRow): StorefrontDraftData {
  const features = Array.isArray(row.features) ? (row.features as DraftFeature[]) : [];
  return {
    displayName: row.displayName,
    primaryColor: row.primaryColor,
    accentColor: row.accentColor,
    logoUrl: row.logoUrl,
    logoBlurDataUrl: row.logoBlurDataUrl,
    stylePreset: resolveStylePreset(row.stylePreset),
    features: features.map((f) => ({ displayName: f.displayName, description: f.description, key: f.key, sortOrder: f.sortOrder })),
  };
}

/**
 * The application's draft. The first time it's needed, the draft starts as a copy of the live storefront,
 * so the editor never opens on empty fields.
 */
export async function getOrCreateDraft(applicationId: string): Promise<StorefrontDraftData> {
  const existing = await prisma.storefrontDraft.findUnique({ where: { applicationId } });
  if (existing) return fromRow(existing);

  const app = await prisma.application.findUnique({
    where: { id: applicationId },
    select: {
      name: true,
      branding: true,
      features: { orderBy: { sortOrder: "asc" }, select: { displayName: true, description: true, key: true, sortOrder: true } },
    },
  });
  if (!app) throw new Error("Application not found");

  const row = await prisma.storefrontDraft.upsert({
    where: { applicationId },
    update: {},
    create: {
      applicationId,
      displayName: app.branding?.displayName ?? app.name,
      primaryColor: app.branding?.primaryColor ?? null,
      accentColor: app.branding?.accentColor ?? null,
      logoUrl: app.branding?.logoUrl ?? null,
      logoBlurDataUrl: app.branding?.logoUrl ? (app.branding?.logoBlurDataUrl ?? null) : null,
      stylePreset: app.branding?.stylePreset ?? null,
      features: app.features,
    },
  });
  return fromRow(row);
}

/** Saves the text, colors and features. The logo is changed only by its own upload. */
export async function saveDraft(
  applicationId: string,
  input: { displayName?: unknown; primaryColor?: unknown; accentColor?: unknown; stylePreset?: unknown; features?: unknown }
): Promise<{ ok: true; draft: StorefrontDraftData } | { ok: false; message: string }> {
  const branding = normalizeBranding({ displayName: input.displayName, primaryColor: input.primaryColor, accentColor: input.accentColor, stylePreset: input.stylePreset });
  if (!branding.ok) return branding;
  const features = validateFeatures(input.features);
  if (!features.ok) return features;
  if (!branding.value.displayName) return { ok: false, message: "displayName is required" };

  await getOrCreateDraft(applicationId);
  const row = await prisma.storefrontDraft.update({
    where: { applicationId },
    data: {
      displayName: branding.value.displayName,
      primaryColor: branding.value.primaryColor,
      accentColor: branding.value.accentColor,
      stylePreset: branding.value.stylePreset,
      features: features.features,
    },
  });
  return { ok: true, draft: fromRow(row) };
}

/** Records the draft's logo after its upload is verified. Doesn't change the live storefront. */
export async function setDraftLogo(applicationId: string, logoUrl: string, logoBlurDataUrl: string | null): Promise<void> {
  await getOrCreateDraft(applicationId);
  await prisma.storefrontDraft.update({ where: { applicationId }, data: { logoUrl, logoBlurDataUrl } });
}

/** Copies the draft into the live storefront. Branding and features change together, in one transaction. */
export async function publishDraft(applicationId: string): Promise<StorefrontDraftData> {
  const draft = await getOrCreateDraft(applicationId);
  await prisma.$transaction([
    prisma.appBranding.upsert({
      where: { applicationId },
      update: {
        displayName: draft.displayName,
        primaryColor: draft.primaryColor,
        accentColor: draft.accentColor,
        logoUrl: draft.logoUrl,
        logoBlurDataUrl: draft.logoBlurDataUrl,
        stylePreset: draft.stylePreset,
      },
      create: {
        applicationId,
        displayName: draft.displayName,
        primaryColor: draft.primaryColor,
        accentColor: draft.accentColor,
        logoUrl: draft.logoUrl,
        logoBlurDataUrl: draft.logoBlurDataUrl,
        stylePreset: draft.stylePreset,
      },
    }),
    prisma.applicationFeature.deleteMany({ where: { applicationId } }),
    prisma.applicationFeature.createMany({
      data: draft.features.map((f, i) => ({ applicationId, displayName: f.displayName, description: f.description, key: f.key, sortOrder: i })),
    }),
  ]);
  return draft;
}
