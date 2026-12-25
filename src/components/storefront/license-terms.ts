import type { StorefrontData } from "./Storefront";

type Plan = StorefrontData["plans"][number];

/** A limit for display: "Unlimited" when it is not set, otherwise the number. */
export function limitLabel(v: number | null | undefined): string {
  return v === undefined || v === null ? "Unlimited" : v.toLocaleString();
}

/**
 * The feature names a plan includes. Uses the plan's flags when it has assignments, and falls back to
 * its own free-text feature list when it does not, so older plans still show what they include.
 */
export function includedFeatureNames(data: Pick<StorefrontData, "features">, plan: Pick<Plan, "includes" | "features">): string[] {
  if (data.features && plan.includes) {
    return data.features.filter((_, i) => plan.includes?.[i]).map((f) => f.displayName);
  }
  return plan.features;
}
