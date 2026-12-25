import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { toCents, toPlanBody, validatePlanForm, type PlanForm } from "@/lib/plan-form";

const base: PlanForm = { name: "Pro", description: "", monthly: "19", annual: "", seats: "", trialDays: "0" };

describe("toCents", () => {
  it("converts dollars to whole cents without float drift", () => {
    assert.equal(toCents("19.99"), 1999);
    assert.equal(toCents("0.10"), 10);
  });

  it("treats blank as null and rejects text", () => {
    assert.equal(toCents("  "), null);
    assert.ok(Number.isNaN(toCents("abc")));
  });
});

describe("validatePlanForm", () => {
  it("accepts a plain monthly plan", () => {
    assert.equal(validatePlanForm(base), null);
  });

  it("requires a name", () => {
    assert.match(validatePlanForm({ ...base, name: "  " }) ?? "", /name/);
  });

  it("requires a monthly price, and allows 0 for free", () => {
    assert.match(validatePlanForm({ ...base, monthly: "" }) ?? "", /monthly price/);
    assert.match(validatePlanForm({ ...base, monthly: "-1" }) ?? "", /monthly price/);
    assert.equal(validatePlanForm({ ...base, monthly: "0" }), null);
  });

  it("rejects a non-numeric annual price", () => {
    assert.match(validatePlanForm({ ...base, annual: "x" }) ?? "", /annual price/);
  });

  it("requires seats to be a whole number of at least 1, or blank", () => {
    assert.match(validatePlanForm({ ...base, seats: "0" }) ?? "", /Seats/);
    assert.match(validatePlanForm({ ...base, seats: "2.5" }) ?? "", /Seats/);
    assert.equal(validatePlanForm({ ...base, seats: "" }), null);
    assert.equal(validatePlanForm({ ...base, seats: "5" }), null);
  });
});

describe("toPlanBody", () => {
  it("sends blank optional fields as null and trims text", () => {
    const body = toPlanBody({ ...base, name: " Pro ", annual: "", seats: "" });
    assert.deepEqual(body, {
      name: "Pro",
      description: null,
      monthlyPriceCents: 1900,
      annualPriceCents: null,
      trialDays: 0,
      seats: null,
    });
  });

  it("converts annual price and seats when given", () => {
    const body = toPlanBody({ ...base, annual: "180", seats: "3", trialDays: "14" });
    assert.equal(body.annualPriceCents, 18000);
    assert.equal(body.seats, 3);
    assert.equal(body.trialDays, 14);
  });
});
