import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { includedFeatureNames, limitLabel } from "@/components/storefront/license-terms";

describe("limitLabel", () => {
  it("shows Unlimited for a limit that is not set", () => {
    assert.equal(limitLabel(null), "Unlimited");
    assert.equal(limitLabel(undefined), "Unlimited");
  });

  it("shows a set limit as its number, including zero", () => {
    assert.equal(limitLabel(0), "0");
    assert.equal(limitLabel(5), "5");
  });
});

describe("includedFeatureNames", () => {
  const data = {
    features: [
      { displayName: "Exports", description: "" },
      { displayName: "Priority support", description: "" },
      { displayName: "API access", description: "" },
    ],
  };

  it("returns the catalog features the plan's flags select, in catalog order", () => {
    const plan = { includes: [false, true, true], features: ["ignored"] };
    assert.deepEqual(includedFeatureNames(data, plan), ["Priority support", "API access"]);
  });

  it("falls back to the plan's own text when it has no assignments", () => {
    const plan = { includes: null, features: ["Email support"] };
    assert.deepEqual(includedFeatureNames(data, plan), ["Email support"]);
  });

  it("falls back to the plan's own text when the catalog is empty", () => {
    const plan = { includes: [true], features: ["Email support"] };
    assert.deepEqual(includedFeatureNames({ features: undefined as never }, plan), ["Email support"]);
  });
});
