import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { subscriptionStatusLabel, type SubscriptionStatus } from "@/components/storefront/order-status";

describe("subscriptionStatusLabel", () => {
  it("gives buyers readable wording for every status", () => {
    const expected: Record<SubscriptionStatus, string> = {
      ACTIVE: "Active",
      PENDING_PAYMENT: "Awaiting payment",
      CANCELED: "Cancelled",
    };
    for (const [status, label] of Object.entries(expected)) {
      assert.equal(subscriptionStatusLabel(status as SubscriptionStatus), label);
    }
  });
});
