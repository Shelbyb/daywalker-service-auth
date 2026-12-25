/**
 * Pure helpers for the plan editor form: dollar text to cents, validation, and the request body.
 * Kept out of the component so the rules can be tested without rendering.
 */

export type PlanForm = {
  name: string;
  description: string;
  monthly: string;
  annual: string;
  seats: string;
  trialDays: string;
};

/** Dollars text to cents. Blank is null. Returns NaN for text that is not a number. */
export function toCents(v: string): number | null {
  if (v.trim() === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n * 100) : NaN;
}

/** Returns the first problem with the form, or null when it can be saved. */
export function validatePlanForm(f: PlanForm): string | null {
  if (!f.name.trim()) return "Give the plan a name.";
  const monthly = toCents(f.monthly);
  if (monthly === null || Number.isNaN(monthly) || monthly < 0) return "Enter a monthly price, or 0 for a free plan.";
  const annual = toCents(f.annual);
  if (annual !== null && Number.isNaN(annual)) return "The annual price must be a number.";
  if (f.seats.trim() !== "" && (!Number.isInteger(Number(f.seats)) || Number(f.seats) < 1)) {
    return "Seats must be a whole number of at least 1, or blank for unlimited.";
  }
  return null;
}

/** The request body for the plan endpoints. Blank optional fields are sent as null. */
export function toPlanBody(f: PlanForm) {
  const monthly = toCents(f.monthly) ?? 0;
  const annual = toCents(f.annual);
  const seats = f.seats.trim() === "" ? null : Number(f.seats);
  return {
    name: f.name.trim(),
    description: f.description.trim() || null,
    monthlyPriceCents: monthly,
    annualPriceCents: annual,
    trialDays: Number(f.trialDays) || 0,
    seats,
  };
}
