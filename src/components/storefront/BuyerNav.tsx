/** Links between the buyer's pages on a storefront: subscriptions, account and back to the storefront. */
export function BuyerNav({ applicationUuid, current, displayName }: { applicationUuid: string; current: "orders" | "account"; displayName: string }) {
  const links = [
    { key: "orders", label: "Subscriptions", href: `/store/${applicationUuid}/orders` },
    { key: "account", label: "Account", href: `/store/${applicationUuid}/account` },
  ] as const;
  return (
    <nav aria-label="Your pages" className="sf-buyer-nav">
      {links.map((l) => (
        <a key={l.key} href={l.href} aria-current={current === l.key ? "page" : undefined} className="sf-buyer-nav-link">
          {l.label}
        </a>
      ))}
      <a href={`/store/${applicationUuid}`} className="sf-buyer-nav-link sf-buyer-nav-back">
        Back to {displayName}
      </a>
    </nav>
  );
}
