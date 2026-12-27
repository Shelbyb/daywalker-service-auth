/**
 * Ready-made pricing setups for common business models. A founder picks one and gets a sensible
 * starting plan list instead of designing one from scratch. Prices are in cents and are only
 * suggestions: they are copied into the application's plans, and the owner edits them there.
 */

export type StarterModel = "saas-seats" | "api-credits" | "one-time-download" | "freemium";

export interface StarterPlan {
  name: string;
  monthlyCents: number;
  /** Seats included in the plan, when the model sells seats. */
  seats?: number;
  /** Credits included per month, when the model sells credits. */
  monthlyCredits?: number;
  /** Days of free trial, if any. */
  trialDays?: number;
  description: string;
}

export interface StarterTemplate {
  model: StarterModel;
  label: string;
  summary: string;
  plans: StarterPlan[];
}

export const STARTER_TEMPLATES: readonly StarterTemplate[] = [
  {
    model: "saas-seats",
    label: "SaaS with seats",
    summary: "Monthly per-team plans with an included seat count and a free trial.",
    plans: [
      { name: "Starter", monthlyCents: 1500, seats: 3, trialDays: 14, description: "For small teams getting started." },
      { name: "Growth", monthlyCents: 4900, seats: 10, trialDays: 14, description: "For growing teams." },
      { name: "Scale", monthlyCents: 14900, seats: 50, trialDays: 14, description: "For larger teams that need more seats." },
    ],
  },
  {
    model: "api-credits",
    label: "API credits",
    summary: "Buy a monthly bundle of credits and spend them on API calls.",
    plans: [
      { name: "Hobby", monthlyCents: 900, monthlyCredits: 5000, description: "5,000 credits a month." },
      { name: "Builder", monthlyCents: 4900, monthlyCredits: 35000, description: "35,000 credits a month." },
      { name: "Production", monthlyCents: 19900, monthlyCredits: 200000, description: "200,000 credits a month." },
    ],
  },
  {
    model: "one-time-download",
    label: "One-time download",
    summary: "A single purchase for a digital product, with no recurring charge.",
    plans: [{ name: "Full access", monthlyCents: 4900, description: "One payment for lifetime access." }],
  },
  {
    model: "freemium",
    label: "Freemium",
    summary: "A free tier to get users in, and one paid tier for the features they need.",
    plans: [
      { name: "Free", monthlyCents: 0, description: "Core features, with usage limits." },
      { name: "Pro", monthlyCents: 1200, trialDays: 7, description: "Everything in Free, plus the paid features." },
    ],
  },
];

export function getStarterTemplate(model: string): StarterTemplate | null {
  return STARTER_TEMPLATES.find((t) => t.model === model) ?? null;
}
