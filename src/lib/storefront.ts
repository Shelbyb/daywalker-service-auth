import prisma from "@/lib/prisma";
import { annualSavingsPercent } from "@/lib/app-plans";
import { isStylePreset, resolveStylePreset } from "@/lib/storefront-presets";

const HEX = /^#[0-9a-fA-F]{6}$/;

export interface BrandingInput {
  displayName?: unknown;
  primaryColor?: unknown;
  accentColor?: unknown;
  logoUrl?: unknown;
  stylePreset?: unknown;
}

export type BrandingResult =
  | { ok: true; value: { displayName: string | null; primaryColor: string | null; accentColor: string | null; logoUrl: string | null; stylePreset: string | null } }
  | { ok: false; message: string };

/**
 * Validates storefront branding. Colors must be 6-digit hex, and the logo must be an https URL.
 * Only those forms are accepted, so branding can't carry script or CSS injection.
 */
export function normalizeBranding(input: BrandingInput): BrandingResult {
  const str = (v: unknown, max: number, field: string): { ok: true; value: string | null } | { ok: false; message: string } => {
    if (v === undefined || v === null || v === "") return { ok: true, value: null };
    if (typeof v !== "string" || v.trim().length > max) return { ok: false, message: `${field} must be up to ${max} characters` };
    return { ok: true, value: v.trim() };
  };
  const name = str(input.displayName, 100, "displayName");
  if (!name.ok) return name;

  for (const [field, v] of [["primaryColor", input.primaryColor], ["accentColor", input.accentColor]] as const) {
    if (v !== undefined && v !== null && v !== "" && (typeof v !== "string" || !HEX.test(v))) {
      return { ok: false, message: `${field} must be a 6-digit hex color like #1f2937` };
    }
  }

  if (input.stylePreset !== undefined && input.stylePreset !== null && input.stylePreset !== "" && !isStylePreset(input.stylePreset)) {
    return { ok: false, message: "stylePreset must be one of modern, classic, minimal or dark" };
  }
  const stylePreset = isStylePreset(input.stylePreset) ? input.stylePreset : null;

  let logoUrl: string | null = null;
  if (input.logoUrl !== undefined && input.logoUrl !== null && input.logoUrl !== "") {
    if (typeof input.logoUrl !== "string" || input.logoUrl.length > 2048) {
      return { ok: false, message: "logoUrl must be an https URL up to 2048 characters" };
    }
    try {
      const url = new URL(input.logoUrl);
      if (url.protocol !== "https:") throw new Error("not https");
      logoUrl = url.toString();
    } catch {
      return { ok: false, message: "logoUrl must be an https URL" };
    }
  }

  return {
    ok: true,
    value: {
      displayName: name.value,
      primaryColor: (input.primaryColor as string | undefined) || null,
      accentColor: (input.accentColor as string | undefined) || null,
      logoUrl,
      stylePreset,
    },
  };
}

/**
 * Public storefront payload for one application. Exposes only what a buyer needs:
 * the name, branding, and ACTIVE plans with their prices, trial, limits and annual savings.
 * Owner details, API keys and credentials are never included.
 */
export async function getStorefront(uuid: string) {
  const app = await prisma.application.findUnique({
    where: { uuid },
    include: {
      branding: true,
      plans: { where: { status: "ACTIVE" }, orderBy: { monthlyPriceCents: "asc" }, include: { planFeatures: true } },
      features: { orderBy: { sortOrder: "asc" } },
    },
  });
  if (!app || app.status !== "ACTIVE") return null;

  return {
    application: { uuid: app.uuid, name: app.name, description: app.description },
    branding: {
      displayName: app.branding?.displayName ?? app.name,
      primaryColor: app.branding?.primaryColor ?? null,
      accentColor: app.branding?.accentColor ?? null,
      logoUrl: app.branding?.logoUrl ?? null,
      logoBlurDataUrl: app.branding?.logoUrl ? (app.branding?.logoBlurDataUrl ?? null) : null,
      stylePreset: resolveStylePreset(app.branding?.stylePreset),
    },
    // Buyer-facing text only: the key the application checks is never sent to buyers
    features: app.features.map((f) => ({ displayName: f.displayName, description: f.description })),
    plans: app.plans.map((p) => {
      // One flag per catalog feature, in catalog order. null means the plan has no feature assignments yet.
      const included = p.planFeatures.length > 0 ? new Set(p.planFeatures.map((f) => f.featureKey)) : null;
      return {
      id: p.id,
      name: p.name,
      description: p.description,
      currency: p.currency,
      monthlyPriceCents: p.monthlyPriceCents,
      annualPriceCents: p.annualPriceCents,
      annualSavingsPercent: annualSavingsPercent(p.monthlyPriceCents, p.annualPriceCents),
      trialDays: p.trialDays,
      monthlyRequests: p.monthlyRequests,
      requestsPerHour: p.requestsPerHour,
      monthlyUniqueUsers: p.monthlyUniqueUsers,
      seats: p.seats,
      features: p.features,
      includes: included ? app.features.map((f) => included.has(f.key)) : null,
      isDefault: p.isDefault,
      };
    }),
  };
}
