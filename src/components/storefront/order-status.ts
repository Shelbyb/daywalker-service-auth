/** The buyer-facing wording for a subscription's status. */
export type SubscriptionStatus = "ACTIVE" | "PENDING_PAYMENT" | "CANCELED";

const LABELS: Record<SubscriptionStatus, string> = {
  ACTIVE: "Active",
  PENDING_PAYMENT: "Awaiting payment",
  CANCELED: "Cancelled",
};

export function subscriptionStatusLabel(status: SubscriptionStatus): string {
  return LABELS[status];
}
