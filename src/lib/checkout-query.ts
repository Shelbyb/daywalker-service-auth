/**
 * Reads the plan and billing interval from a hosted checkout or order-complete URL. Anything missing
 * or unrecognised falls back to a safe default, so a hand-edited URL never breaks the page.
 */

export type BillingInterval = "month" | "year";

export function parseInterval(value: unknown): BillingInterval {
  return value === "year" ? "year" : "month";
}

/** The plan id from a query value, or null. Only a single non-empty string counts. */
export function parsePlanId(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value : null;
}
