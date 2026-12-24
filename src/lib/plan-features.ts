import prisma from "@/lib/prisma";

const MAX_KEYS = 200;
const MAX_KEY_LENGTH = 120;

/** Validates a plan's included feature keys: unique, non-empty strings. */
export function normalizeIncludedKeys(input: unknown): { ok: true; keys: string[] } | { ok: false; message: string } {
  if (!Array.isArray(input) || input.length > MAX_KEYS) {
    return { ok: false, message: `includedKeys must be an array of at most ${MAX_KEYS} feature keys` };
  }
  const keys: string[] = [];
  for (const k of input) {
    if (typeof k !== "string" || !k.trim() || k.trim().length > MAX_KEY_LENGTH) {
      return { ok: false, message: `each feature key must be 1–${MAX_KEY_LENGTH} characters` };
    }
    keys.push(k.trim());
  }
  return { ok: true, keys: [...new Set(keys)] };
}

/** Feature keys each plan includes, for every plan of one application. */
export async function listPlanFeatureKeys(applicationId: string): Promise<Map<string, string[]>> {
  const rows = await prisma.planFeature.findMany({
    where: { plan: { applicationId } },
    select: { planId: true, featureKey: true },
  });
  const byPlan = new Map<string, string[]>();
  for (const r of rows) {
    const list = byPlan.get(r.planId) ?? [];
    list.push(r.featureKey);
    byPlan.set(r.planId, list);
  }
  return byPlan;
}

/** Replaces a plan's included features with the given keys, in one transaction. */
export async function setPlanFeatureKeys(planId: string, keys: string[]): Promise<void> {
  await prisma.$transaction([
    prisma.planFeature.deleteMany({ where: { planId } }),
    prisma.planFeature.createMany({ data: keys.map((featureKey) => ({ planId, featureKey })) }),
  ]);
}
