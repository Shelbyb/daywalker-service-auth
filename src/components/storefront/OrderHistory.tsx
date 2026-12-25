"use client";

import { useEffect, useState } from "react";
import { formatPrice } from "./format";
import { resolveStylePreset } from "@/lib/storefront-presets";
import type { StorefrontData } from "./Storefront";
import { BuyerNav } from "./BuyerNav";

type Subscription = {
  id: string;
  status: "ACTIVE" | "PENDING_PAYMENT" | "CANCELED";
  createdAt: string;
  plan: { name: string; currency: string; monthlyPriceCents: number; annualPriceCents: number | null };
};

const STATUS_LABEL: Record<Subscription["status"], string> = {
  ACTIVE: "Active",
  PENDING_PAYMENT: "Awaiting payment",
  CANCELED: "Cancelled",
};

/**
 * The buyer's subscriptions to this application. Loads from the signed-in buyer's own endpoint, so
 * it shows nothing to a visitor who is not signed in.
 */
export function OrderHistoryView({ data, applicationUuid }: { data: StorefrontData; applicationUuid: string }) {
  const [subs, setSubs] = useState<Subscription[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/v1/apps/${applicationUuid}/subscriptions`, { credentials: "same-origin" })
      .then(async (res) => {
        if (!res.ok) throw new Error("load failed");
        const body = (await res.json()) as { subscriptions: Subscription[] };
        if (!cancelled) setSubs(body.subscriptions);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [applicationUuid]);

  return (
    <section className="sf-root sf-orders" data-style={resolveStylePreset(data.branding.stylePreset)} aria-label="Your orders">
      <BuyerNav applicationUuid={applicationUuid} current="orders" displayName={data.branding.displayName} />
      <header className="sf-header">
        <p className="sf-eyebrow">{data.branding.displayName}</p>
        <h2>Your subscriptions</h2>
      </header>
      {failed && <p role="alert">We couldn&apos;t load your subscriptions. Try again in a moment.</p>}
      {!failed && subs === null && <p className="sf-small">Loading…</p>}
      {subs?.length === 0 && (
        <div className="sf-summary">
          <p>You don&apos;t have any subscriptions yet.</p>
        </div>
      )}
      {subs && subs.length > 0 && (
        <ul className="sf-orders-list">
          {subs.map((s) => (
            <li key={s.id} className="sf-summary">
              <div className="sf-orders-row">
                <h3>{s.plan.name}</h3>
                <span className="sf-orders-status" data-status={s.status.toLowerCase()}>
                  {STATUS_LABEL[s.status]}
                </span>
              </div>
              <p className="sf-small">
                Started {new Date(s.createdAt).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" })} ·{" "}
                {formatPrice(s.plan.monthlyPriceCents, s.plan.currency)} / month
                {s.plan.annualPriceCents !== null && ` or ${formatPrice(s.plan.annualPriceCents, s.plan.currency)} / year`}
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
