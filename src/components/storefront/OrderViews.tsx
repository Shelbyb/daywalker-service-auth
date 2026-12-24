"use client";
import { CheckoutButton } from "./CheckoutButton";
import { formatPrice } from "./format";
import type { StorefrontData } from "./Storefront";
import { resolveStylePreset } from "@/lib/storefront-presets";

/**
 * The storefront's own checkout review and order-complete pages. Shared by the live pages and the
 * editor preview. Payment entry stays on Stripe: "Continue to payment" starts the Checkout session.
 */

export interface CheckoutViewProps {
  data: StorefrontData;
  planId: string | null;
  interval: "month" | "year";
  apiBase?: string;
  /** Hosted pages pass true (session cookie). In the editor preview it is false and the button is inert. */
  useSessionCookie?: boolean;
  /** The preview renders the same content but the button does nothing. */
  preview?: boolean;
}

export function CheckoutView({ data, planId, interval, apiBase = "", useSessionCookie = false, preview = false }: CheckoutViewProps) {
  const plan = data.plans.find((p) => p.id === planId) ?? data.plans[0];
  if (!plan) return <p className="sf-root">This storefront has no plans to subscribe to.</p>;

  const annual = interval === "year" && plan.annualPriceCents !== null;
  const cents = annual ? plan.annualPriceCents! : plan.monthlyPriceCents;
  const period = annual ? "year" : "month";

  return (
    <section className="sf-root sf-checkout" data-style={resolveStylePreset(data.branding.stylePreset)} aria-label="Review your subscription">
      <header className="sf-header">
        <h2>Review your subscription</h2>
        <p>{data.branding.displayName}</p>
      </header>
      <div className="sf-summary">
        <h3>{plan.name}</h3>
        {plan.description && <p>{plan.description}</p>}
        <p className="sf-price">
          <strong>{formatPrice(cents, plan.currency)}</strong> per {period}
        </p>
        {plan.trialDays > 0 && <p>Includes a {plan.trialDays}-day free trial. You won&apos;t be charged until it ends.</p>}
        <div className="sf-line">
          <span>Total today</span>
          <span>{plan.trialDays > 0 ? formatPrice(0, plan.currency) : formatPrice(cents, plan.currency)}</span>
        </div>
        <p className="sf-small">You can cancel any time from your account.</p>
      </div>
      {preview ? (
        <button type="button" className="sf-button" disabled>
          Continue to payment
        </button>
      ) : (
        <CheckoutButton
          apiBase={apiBase}
          applicationUuid={data.application.uuid}
          planId={plan.id}
          interval={period}
          accessToken={null}
          useSessionCookie={useSessionCookie}
          label="Continue to payment"
        />
      )}
    </section>
  );
}

export interface OrderCompleteViewProps {
  data: StorefrontData;
  /** Link back to the storefront. Hosted pages pass the storefront path. */
  backHref?: string;
}

export function OrderCompleteView({ data, backHref }: OrderCompleteViewProps) {
  return (
    <section className="sf-root sf-complete" data-style={resolveStylePreset(data.branding.stylePreset)} aria-label="Order complete">
      <header className="sf-header">
        {/* eslint-disable-next-line @next/next/no-img-element -- embeds run outside Next.js, where next/image is unavailable */}
        {data.branding.logoUrl && <img src={data.branding.logoUrl} alt="" className="sf-logo" />}
        <p className="sf-eyebrow">Thank you!</p>
        <h2>Thanks for subscribing</h2>
      </header>
      <p>
        Your subscription to {data.branding.displayName} is being set up. You&apos;ll get a confirmation email shortly.
      </p>
      {backHref && (
        <p>
          <a className="sf-button" href={backHref}>
            Back to {data.branding.displayName}
          </a>
        </p>
      )}
    </section>
  );
}
