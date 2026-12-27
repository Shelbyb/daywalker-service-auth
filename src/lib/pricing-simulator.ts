/**
 * Back-of-envelope revenue model for a set of plans. Pure arithmetic: no I/O, no database.
 * All money is integer cents. Rounding is done once per line, at the end.
 */

export interface SimPlan {
  name: string;
  /** Monthly price in cents. 0 is allowed for a free tier. */
  monthlyCents: number;
  /** Expected number of paying customers on this plan. */
  customers: number;
}

export interface SimOptions {
  /** Percentage fee the payment processor takes per charge, e.g. 2.9. */
  processorPercent: number;
  /** Fixed fee per charge in cents, e.g. 30. */
  processorFixedCents: number;
  /** Monthly churn as a fraction, e.g. 0.05 for 5%. Used for the lifetime estimate. */
  monthlyChurn: number;
}

export interface SimLine {
  name: string;
  grossMonthlyCents: number;
  feeMonthlyCents: number;
  netMonthlyCents: number;
}

export interface SimResult {
  lines: SimLine[];
  grossMrrCents: number;
  feesMonthlyCents: number;
  netMrrCents: number;
  netArrCents: number;
  payingCustomers: number;
  /** Average months a customer stays, or null when churn is 0 (unbounded). */
  expectedLifetimeMonths: number | null;
  /** Net revenue per paying customer per month, or 0 with no customers. */
  arpuNetCents: number;
}

const isPaidWithCustomers = (p: SimPlan) => p.monthlyCents > 0 && p.customers > 0;

export function simulatePricing(plans: SimPlan[], options: SimOptions): SimResult {
  assertValid(plans, options);

  const lines: SimLine[] = plans.map((plan) => {
    if (!isPaidWithCustomers(plan)) {
      return { name: plan.name, grossMonthlyCents: 0, feeMonthlyCents: 0, netMonthlyCents: 0 };
    }
    const gross = plan.monthlyCents * plan.customers;
    const fee = Math.round((gross * options.processorPercent) / 100) + options.processorFixedCents * plan.customers;
    return { name: plan.name, grossMonthlyCents: gross, feeMonthlyCents: fee, netMonthlyCents: gross - fee };
  });

  const grossMrrCents = sum(lines.map((l) => l.grossMonthlyCents));
  const feesMonthlyCents = sum(lines.map((l) => l.feeMonthlyCents));
  const netMrrCents = grossMrrCents - feesMonthlyCents;
  const payingCustomers = sum(plans.filter(isPaidWithCustomers).map((p) => p.customers));

  return {
    lines,
    grossMrrCents,
    feesMonthlyCents,
    netMrrCents,
    netArrCents: netMrrCents * 12,
    payingCustomers,
    expectedLifetimeMonths: options.monthlyChurn > 0 ? Math.round((1 / options.monthlyChurn) * 10) / 10 : null,
    arpuNetCents: payingCustomers > 0 ? Math.round(netMrrCents / payingCustomers) : 0,
  };
}

function sum(values: number[]): number {
  return values.reduce((total, v) => total + v, 0);
}

function assertValid(plans: SimPlan[], options: SimOptions): void {
  for (const p of plans) {
    if (!Number.isInteger(p.monthlyCents) || p.monthlyCents < 0) throw new RangeError(`${p.name}: price must be whole cents, zero or more`);
    if (!Number.isInteger(p.customers) || p.customers < 0) throw new RangeError(`${p.name}: customers must be a whole number, zero or more`);
  }
  if (options.processorPercent < 0 || options.processorPercent > 100) throw new RangeError("processorPercent must be between 0 and 100");
  if (!Number.isInteger(options.processorFixedCents) || options.processorFixedCents < 0) throw new RangeError("processorFixedCents must be whole cents, zero or more");
  if (options.monthlyChurn < 0 || options.monthlyChurn > 1) throw new RangeError("monthlyChurn must be between 0 and 1");
}
