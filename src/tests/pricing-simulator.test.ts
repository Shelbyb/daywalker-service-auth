import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { simulatePricing } from "@/lib/pricing-simulator";

const noFees = { processorPercent: 0, processorFixedCents: 0, monthlyChurn: 0 };

describe("simulatePricing", () => {
  it("sums gross revenue across plans", () => {
    const r = simulatePricing(
      [
        { name: "Pro", monthlyCents: 2000, customers: 10 },
        { name: "Team", monthlyCents: 5000, customers: 2 },
      ],
      noFees,
    );
    assert.equal(r.grossMrrCents, 30000);
    assert.equal(r.netMrrCents, 30000);
    assert.equal(r.netArrCents, 360000);
    assert.equal(r.payingCustomers, 12);
  });

  it("subtracts percentage and fixed processor fees per charge", () => {
    const r = simulatePricing([{ name: "Pro", monthlyCents: 1000, customers: 10 }], {
      processorPercent: 2.9,
      processorFixedCents: 30,
      monthlyChurn: 0,
    });
    // 10000 * 2.9% = 290, plus 10 * 30 = 300, total 590
    assert.equal(r.feesMonthlyCents, 590);
    assert.equal(r.netMrrCents, 9410);
  });

  it("does not charge fees on free plans", () => {
    const r = simulatePricing([{ name: "Free", monthlyCents: 0, customers: 500 }], {
      processorPercent: 2.9,
      processorFixedCents: 30,
      monthlyChurn: 0,
    });
    assert.equal(r.feesMonthlyCents, 0);
    assert.equal(r.payingCustomers, 0);
    assert.equal(r.arpuNetCents, 0);
  });

  it("estimates lifetime from churn and returns null with zero churn", () => {
    const churning = simulatePricing([{ name: "Pro", monthlyCents: 1000, customers: 1 }], {
      ...noFees,
      monthlyChurn: 0.05,
    });
    assert.equal(churning.expectedLifetimeMonths, 20);
    assert.equal(simulatePricing([{ name: "Pro", monthlyCents: 1000, customers: 1 }], noFees).expectedLifetimeMonths, null);
  });

  it("rejects fractional cents and out-of-range rates", () => {
    assert.throws(() => simulatePricing([{ name: "x", monthlyCents: 10.5, customers: 1 }], noFees), RangeError);
    assert.throws(() => simulatePricing([], { ...noFees, processorPercent: 150 }), RangeError);
    assert.throws(() => simulatePricing([], { ...noFees, monthlyChurn: 2 }), RangeError);
  });
});
