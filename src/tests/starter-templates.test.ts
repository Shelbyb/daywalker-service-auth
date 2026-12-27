import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { STARTER_TEMPLATES, getStarterTemplate } from "@/lib/starter-templates";

describe("starter templates", () => {
  it("has one template per model", () => {
    const models = STARTER_TEMPLATES.map((t) => t.model);
    assert.equal(new Set(models).size, models.length);
    assert.equal(models.length, 4);
  });

  it("gives every plan a unique name, a whole-cent price and a description", () => {
    for (const t of STARTER_TEMPLATES) {
      const names = t.plans.map((p) => p.name);
      assert.equal(new Set(names).size, names.length, `${t.model} has duplicate plan names`);
      for (const p of t.plans) {
        assert.ok(Number.isInteger(p.monthlyCents) && p.monthlyCents >= 0, `${t.model}/${p.name} price`);
        assert.ok(p.description.length > 0, `${t.model}/${p.name} description`);
      }
    }
  });

  it("keeps the price order sensible within seat and credit templates", () => {
    for (const model of ["saas-seats", "api-credits"] as const) {
      const prices = getStarterTemplate(model)!.plans.map((p) => p.monthlyCents);
      assert.deepEqual([...prices].sort((a, b) => a - b), prices, `${model} prices should rise`);
    }
  });

  it("includes a free tier in the freemium template", () => {
    const free = getStarterTemplate("freemium")!.plans.find((p) => p.monthlyCents === 0);
    assert.ok(free);
  });

  it("returns null for an unknown model", () => {
    assert.equal(getStarterTemplate("nope"), null);
  });
});
