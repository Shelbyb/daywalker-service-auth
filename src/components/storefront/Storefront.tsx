"use client";
import { useStorefrontStore, type Interval } from "./store";
import { formatPrice } from "./format";
import { CheckoutButton } from "./CheckoutButton";

export interface StorefrontPlan {
  id: string;
  name: string;
  description: string | null;
  currency: string;
  monthlyPriceCents: number;
  annualPriceCents: number | null;
  annualSavingsPercent: number | null;
  trialDays: number;
  features: string[];
}

export interface StorefrontData {
  application: { uuid: string; name: string };
  branding: { displayName: string; primaryColor: string | null; accentColor: string | null; logoUrl: string | null };
  plans: StorefrontPlan[];
}

export interface StorefrontProps {
  data: StorefrontData;
  apiBase: string;
  accessToken: string | null;
}

/**
 * Embeddable storefront. Colors come from the creator's branding as CSS custom properties,
 * so the creator's styles can override the defaults with plain CSS.
 */
export function Storefront({ data, apiBase, accessToken }: StorefrontProps) {
  const interval = useStorefrontStore((s) => s.interval);
  const setInterval = useStorefrontStore((s) => s.setInterval);

  const style = {
    "--sf-primary": data.branding.primaryColor ?? "#1f2937",
    "--sf-accent": data.branding.accentColor ?? "#2563eb",
  } as React.CSSProperties;

  const hasAnnual = data.plans.some((p) => p.annualPriceCents !== null);

  return (
    <section style={style} className="sf-root" aria-label={`${data.branding.displayName} plans`}>
      <header className="sf-header">
        {/* eslint-disable-next-line @next/next/no-img-element -- creator-hosted logos come from arbitrary https hosts; next/image would need every host allow-listed */}
        {data.branding.logoUrl && <img src={data.branding.logoUrl} alt="" className="sf-logo" loading="lazy" />}
        <h2>{data.branding.displayName}</h2>
      </header>

      {hasAnnual && (
        <div role="group" aria-label="Billing interval" className="sf-toggle">
          {(["month", "year"] as Interval[]).map((i) => (
            <button key={i} type="button" aria-pressed={interval === i} onClick={() => setInterval(i)}>
              {i === "month" ? "Monthly" : "Annual"}
            </button>
          ))}
        </div>
      )}

      <ul className="sf-plans">
        {data.plans.map((plan) => {
          const useAnnual = interval === "year" && plan.annualPriceCents !== null;
          const cents = useAnnual ? plan.annualPriceCents! : plan.monthlyPriceCents;
          const free = plan.monthlyPriceCents === 0;
          return (
            <li key={plan.id} className="sf-plan">
              <h3>{plan.name}</h3>
              {plan.description && <p>{plan.description}</p>}
              <p className="sf-price">
                {free ? "Free" : formatPrice(cents, plan.currency)}
                {!free && <span>/{useAnnual ? "year" : "month"}</span>}
              </p>
              {useAnnual && plan.annualSavingsPercent !== null && (
                <p className="sf-savings">Save {plan.annualSavingsPercent}% with annual billing</p>
              )}
              {!free && plan.trialDays > 0 && <p className="sf-trial">{plan.trialDays}-day free trial, card required, no charge until it ends</p>}
              <ul className="sf-features">
                {plan.features.map((f) => <li key={f}>{f}</li>)}
              </ul>
              {free ? (
                <CheckoutButton apiBase={apiBase} applicationUuid={data.application.uuid} planId={plan.id} interval="month" accessToken={accessToken} label="Get started" />
              ) : (
                <CheckoutButton apiBase={apiBase} applicationUuid={data.application.uuid} planId={plan.id} interval={useAnnual ? "year" : "month"} accessToken={accessToken} />
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
