"use client";
import { useStorefrontStore, type Interval } from "./store";
import { formatPrice } from "./format";
import { CheckoutButton } from "./CheckoutButton";
import { BuyerSignIn } from "./BuyerSignIn";
import { StorefrontLogo } from "./StorefrontLogo";
import { resolveStylePreset } from "@/lib/storefront-presets";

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
  /** Licensing limits. null means unlimited. */
  seats?: number | null;
  monthlyRequests?: number | null;
  requestsPerHour?: number | null;
  monthlyUniqueUsers?: number | null;
  /** One flag per feature in data.features, in the same order. null when the plan has no assignments yet. */
  includes?: boolean[] | null;
}

export interface StorefrontData {
  application: { uuid: string; name: string };
  branding: { displayName: string; primaryColor: string | null; accentColor: string | null; logoUrl: string | null; logoBlurDataUrl?: string | null; stylePreset?: string | null };
  plans: StorefrontPlan[];
  features?: Array<{ displayName: string; description: string }>;
}

export interface StorefrontProps {
  data: StorefrontData;
  apiBase: string;
  accessToken: string | null;
  /**
   * Hosted pages set this to render the logo with next/image. Embeds on other sites leave it unset
   * and get a plain <img>, because next/image only works inside a Next.js app.
   */
  optimizeLogo?: boolean;
  /**
   * Hosted pages only: whether the request carries a valid session cookie. When false, the sign-in
   * form is shown. When true, checkout sends the cookie. Embeds leave it unset and use accessToken.
   */
  buyerSignedIn?: boolean;
}

function defaultLogo(src: string) {
  // eslint-disable-next-line @next/next/no-img-element -- embeds run outside Next.js, where next/image is unavailable
  return <img src={src} alt="" className="sf-logo" loading="lazy" decoding="async" />;
}

/**
 * Embeddable storefront. Colors come from the creator's branding as CSS custom properties,
 * so the creator's styles can override the defaults with plain CSS.
 */
export function Storefront({ data, apiBase, accessToken, optimizeLogo = false, buyerSignedIn }: StorefrontProps) {
  const interval = useStorefrontStore((s) => s.interval);
  const setInterval = useStorefrontStore((s) => s.setInterval);

  const style = {
    "--sf-primary": data.branding.primaryColor ?? "#1f2937",
    "--sf-accent": data.branding.accentColor ?? "#2563eb",
  } as React.CSSProperties;

  const hasAnnual = data.plans.some((p) => p.annualPriceCents !== null);

  return (
    <section style={style} className="sf-root" data-style={resolveStylePreset(data.branding.stylePreset)} aria-label={`${data.branding.displayName} plans`}>
      <header className="sf-header">
        {data.branding.logoUrl && (optimizeLogo ? <StorefrontLogo src={data.branding.logoUrl} blurDataUrl={data.branding.logoBlurDataUrl} /> : defaultLogo(data.branding.logoUrl))}
        <h2>{data.branding.displayName}</h2>
      </header>

      {buyerSignedIn === false && <BuyerSignIn applicationUuid={data.application.uuid} />}

      {hasAnnual && (
        <div role="group" aria-label="Billing interval" className="sf-toggle">
          {(["month", "year"] as Interval[]).map((i) => (
            <button key={i} type="button" aria-pressed={interval === i} onClick={() => setInterval(i)}>
              {i === "month" ? "Monthly" : "Annual"}
            </button>
          ))}
        </div>
      )}

      {data.features && data.features.length > 0 && (
        <ul aria-label="What's included" className="sf-features">
          {data.features.map((f) => (
            <li key={f.displayName}>
              <strong>{f.displayName}</strong>
              {f.description && <span> — {f.description}</span>}
            </li>
          ))}
        </ul>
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
              {plan.seats !== undefined && plan.seats !== null && <p className="sf-seats">Up to {plan.seats} {plan.seats === 1 ? "seat" : "seats"}</p>}
              {!free && plan.trialDays > 0 && <p className="sf-trial">{plan.trialDays}-day free trial, card required, no charge until it ends</p>}
              <ul className="sf-features">
                {planBullets(data, plan).map((f) => <li key={f}>{f}</li>)}
              </ul>
              {free ? (
                <CheckoutButton apiBase={apiBase} applicationUuid={data.application.uuid} planId={plan.id} interval="month" accessToken={accessToken} useSessionCookie={buyerSignedIn === true} label="Get started" />
              ) : (
                <CheckoutButton apiBase={apiBase} applicationUuid={data.application.uuid} planId={plan.id} interval={useAnnual ? "year" : "month"} accessToken={accessToken} useSessionCookie={buyerSignedIn === true} />
              )}
            </li>
          );
        })}
      </ul>

      {data.plans.length > 1 && <FeatureMatrix plans={data.plans} catalog={data.features ?? []} />}
    </section>
  );
}

const LIMIT_ROWS: Array<{ key: "seats" | "monthlyRequests" | "requestsPerHour" | "monthlyUniqueUsers"; label: string; unit?: string }> = [
  { key: "seats", label: "Seats" },
  { key: "monthlyRequests", label: "Requests per month" },
  { key: "requestsPerHour", label: "Requests per hour" },
  { key: "monthlyUniqueUsers", label: "Unique users per month" },
];

/** Compares plans row by row: licensing limits first, then every feature any plan includes. */
/** Bullets for a plan card: the catalog features it includes, or its own list before any assignments exist. */
function planBullets(data: StorefrontData, plan: StorefrontPlan): string[] {
  if (plan.includes && data.features) {
    return data.features.filter((_, i) => plan.includes?.[i]).map((f) => f.displayName);
  }
  return plan.features;
}

/**
 * Compares plans row by row. Rows come from the application's feature catalog, so every tier is
 * built from the same list. Before any catalog exists, the plans' own feature lists are used.
 */
function FeatureMatrix({ plans, catalog }: { plans: StorefrontPlan[]; catalog: Array<{ displayName: string }> }) {
  const legacy = Array.from(new Set(plans.flatMap((p) => p.features)));
  const rows: Array<{ label: string; has: (p: StorefrontPlan) => boolean }> =
    catalog.length > 0
      ? catalog.map((f, i) => ({ label: f.displayName, has: (p: StorefrontPlan) => Boolean(p.includes?.[i]) }))
      : legacy.map((f) => ({ label: f, has: (p: StorefrontPlan) => p.features.includes(f) }));
  const limitText = (v: number | null | undefined) => (v === undefined || v === null ? "Unlimited" : v.toLocaleString());
  return (
    <div className="sf-matrix-wrap">
      <table className="sf-matrix">
        <caption className="sf-sr">Compare plans</caption>
        <thead>
          <tr>
            <th scope="col"><span className="sf-sr">Feature</span></th>
            {plans.map((p) => (
              <th scope="col" key={p.id}>{p.name}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {LIMIT_ROWS.map((row) => (
            <tr key={row.key}>
              <th scope="row">{row.label}</th>
              {plans.map((p) => (
                <td key={p.id}>{limitText(p[row.key])}</td>
              ))}
            </tr>
          ))}
          {rows.map((row) => (
            <tr key={row.label}>
              <th scope="row">{row.label}</th>
              {plans.map((p) => (
                <td key={p.id}>{row.has(p) ? <span className="sf-yes" aria-label="Included">✓</span> : <span className="sf-no" aria-label="Not included">–</span>}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
