/**
 * Platform fees, the only place they are set. Payments run through Stripe Connect:
 * the buyer pays the connected creator's account, and the platform keeps `applicationFeePercent`
 * plus `applicationFeeFixedCents` per charge. Change the numbers here, not in code.
 */
export const PLATFORM_FEES = {
  /** Percent of each charge kept by the platform, e.g. 5 means 5%. */
  applicationFeePercent: 5,
  /** Fixed amount in cents kept per charge, on top of the percentage. */
  applicationFeeFixedCents: 30,
} as const;

/** Platform fee for one charge, in cents. Never more than the charge itself. */
export function platformFeeCents(chargeCents: number): number {
  const percent = Math.round((chargeCents * PLATFORM_FEES.applicationFeePercent) / 100);
  return Math.min(chargeCents, percent + PLATFORM_FEES.applicationFeeFixedCents);
}
