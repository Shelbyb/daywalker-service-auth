"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faBan, faBoxOpen, faBuilding, faCopy, faKey, faPlus, faRotate, faShieldHalved, faTrashCan, faUsers, faLink } from "@fortawesome/free-solid-svg-icons";
import { Button } from "@/components/ui/Button";
import { Card, CardDescription, CardTitle } from "@/components/ui/Card";
import { Modal } from "@/components/ui/Modal";
import { Skeleton } from "@/components/ui/Skeleton";
import { SearchInput } from "@/components/ui/Pagination";

/* ----------------------------------------------------------------------------------------------
 * Types. Mirror the JSON returned by /api/v1/admin/licensing/*.
 * -------------------------------------------------------------------------------------------- */

type LicenseStatus = "active" | "past_due" | "canceled" | "revoked";

interface Product {
  id: string;
  name: string;
  channels: "web" | "desktop" | "both";
}

interface Account {
  id: string;
  name: string;
  products: Product[];
  _count: { licenses: number };
}

interface LicenseRow {
  id: string;
  plan: string;
  features: string[];
  status: LicenseStatus;
  seats: number;
  seats_used: number;
  currentPeriodEnd: string;
  entitlementEpoch: number;
  customer: { externalId: string; email: string | null };
  product: Product;
  account: { id: string; name: string };
}

interface LicenseDetail extends LicenseRow {
  devices: Array<{ id: string; installId: string; label: string | null; platform: string | null; appVersion: string | null; status: string; lastSeenAt: string }>;
  keys: Array<{ id: string; lastFour: string; createdAt: string }>;
}

interface RevealedKey {
  title: string;
  key: string;
  note: string;
}

/* ----------------------------------------------------------------------------------------------
 * Helpers
 * -------------------------------------------------------------------------------------------- */

const STATUS_LABEL: Record<LicenseStatus, string> = {
  active: "Active",
  past_due: "Past due",
  canceled: "Canceled",
  revoked: "Revoked",
};

const STATUS_STYLE: Record<LicenseStatus, string> = {
  active: "bg-emerald-500/10 text-emerald-300 ring-emerald-500/30",
  past_due: "bg-amber-500/10 text-amber-300 ring-amber-500/30",
  canceled: "bg-slate-500/10 text-slate-300 ring-slate-500/30",
  revoked: "bg-rose-500/10 text-rose-300 ring-rose-500/30",
};

const CHANNEL_LABEL: Record<Product["channels"], string> = {
  web: "Web",
  desktop: "Desktop",
  both: "Web and desktop",
};

const formatDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
const formatDateTime = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

/** Calls an admin endpoint and throws a readable message on failure. */
async function api<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const res = await fetch(path, {
    method: init?.method ?? (init?.body !== undefined ? "POST" : "GET"),
    headers: init?.body !== undefined ? { "content-type": "application/json" } : undefined,
    body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error?.message ?? data?.message ?? "Something went wrong. Try again.");
  return data as T;
}

function StatusBadge({ status }: { status: LicenseStatus }) {
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${STATUS_STYLE[status]}`}>
      {STATUS_LABEL[status]}
    </span>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1.5">
      <span className="text-sm font-medium text-slate-200">{label}</span>
      {children}
      {hint && <span className="block text-xs text-slate-500">{hint}</span>}
    </label>
  );
}

const inputClass =
  "w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500";

function ErrorLine({ message }: { message: string | null }) {
  if (!message) return null;
  return <p className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-200">{message}</p>;
}

/** Shows an activation or API key once, with a copy button. */
function KeyReveal({ revealed, onClose }: { revealed: RevealedKey | null; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <Modal isOpen={!!revealed} onClose={onClose} title={revealed?.title ?? ""} description="Copy it now. It is shown only once and cannot be retrieved later.">
      {revealed && (
        <div className="space-y-4">
          <div className="flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-950 p-3">
            <code className="flex-1 break-all font-mono text-sm text-slate-100">{revealed.key}</code>
            <Button
              variant="outline"
              size="sm"
              onClick={async () => {
                await navigator.clipboard.writeText(revealed.key);
                setCopied(true);
              }}
            >
              <FontAwesomeIcon icon={faCopy} className="mr-2 h-3.5 w-3.5" />
              {copied ? "Copied" : "Copy"}
            </Button>
          </div>
          <p className="text-sm text-slate-400">{revealed.note}</p>
          <div className="flex justify-end">
            <Button onClick={onClose}>Done</Button>
          </div>
        </div>
      )}
    </Modal>
  );
}

/* ----------------------------------------------------------------------------------------------
 * Page
 * -------------------------------------------------------------------------------------------- */

type Tab = "licenses" | "catalog" | "activity" | "tokens";

export default function AdminLicensesPage() {
  const [tab, setTab] = useState<Tab>("licenses");
  const [licenses, setLicenses] = useState<LicenseRow[]>([]);
  const [counts, setCounts] = useState<Record<LicenseStatus, number>>({ active: 0, past_due: 0, canceled: 0, revoked: 0 });
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | LicenseStatus>("all");
  // Ignores responses to a search or filter the user has already changed.
  const requestSeq = useRef(0);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showNewLicense, setShowNewLicense] = useState(false);
  const [showNewAccount, setShowNewAccount] = useState(false);
  const [showNewProduct, setShowNewProduct] = useState<string | null>(null);
  const [showNewKey, setShowNewKey] = useState(false);
  const [revealed, setRevealed] = useState<RevealedKey | null>(null);

  const listQuery = useCallback(() => {
    const qs = new URLSearchParams({ limit: "50" });
    const q = search.trim();
    if (q) qs.set("q", q);
    if (statusFilter !== "all") qs.set("status", statusFilter);
    return qs.toString();
  }, [search, statusFilter]);

  /** Loads the first page for the current search and filter, plus the accounts. */
  const reload = useCallback(async () => {
    const seq = ++requestSeq.current;
    setLoadError(null);
    try {
      const [l, a] = await Promise.all([
        api<{ licenses: LicenseRow[]; nextCursor: string | null; counts: Record<LicenseStatus, number> }>(`/api/v1/admin/licensing/licenses?${listQuery()}`),
        api<{ accounts: Account[] }>("/api/v1/admin/licensing/accounts"),
      ]);
      if (seq !== requestSeq.current) return;
      setLicenses(l.licenses);
      setCounts(l.counts);
      setNextCursor(l.nextCursor);
      setAccounts(a.accounts);
    } catch (err) {
      if (seq === requestSeq.current) setLoadError((err as Error).message);
    } finally {
      if (seq === requestSeq.current) setLoading(false);
    }
  }, [listQuery]);

  /** Appends the next page of the same search and filter. */
  const loadMore = useCallback(async () => {
    if (!nextCursor) return;
    const seq = requestSeq.current;
    setLoadingMore(true);
    try {
      const l = await api<{ licenses: LicenseRow[]; nextCursor: string | null }>(
        `/api/v1/admin/licensing/licenses?${listQuery()}&cursor=${encodeURIComponent(nextCursor)}`
      );
      if (seq !== requestSeq.current) return;
      setLicenses((prev) => [...prev, ...l.licenses]);
      setNextCursor(l.nextCursor);
    } catch (err) {
      if (seq === requestSeq.current) setLoadError((err as Error).message);
    } finally {
      setLoadingMore(false);
    }
  }, [listQuery, nextCursor]);

  // Search waits a moment after typing; a status change loads at once.
  useEffect(() => {
    const t = setTimeout(reload, search ? 250 : 0);
    return () => clearTimeout(t);
  }, [reload, search]);

  const totalCount = useMemo(() => counts.active + counts.past_due + counts.canceled + counts.revoked, [counts]);
  const filtersActive = search.trim() !== "" || statusFilter !== "all";

  return (
    <div className="space-y-8 animate-in fade-in-50 duration-300">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-white">Licenses</h1>
          <p className="mt-1 text-sm text-slate-400">
            Who has access to which product, the devices they activated, and the keys they use to unlock the desktop app.
          </p>
        </div>
        <div className="flex gap-3">
          <Button variant="outline" onClick={() => setShowNewAccount(true)}>
            <FontAwesomeIcon icon={faBuilding} className="mr-2 h-3.5 w-3.5" />
            New account
          </Button>
          <Button onClick={() => setShowNewLicense(true)} disabled={accounts.length === 0}>
            <FontAwesomeIcon icon={faPlus} className="mr-2 h-3.5 w-3.5" />
            New license
          </Button>
        </div>
      </div>

      <div className="inline-flex rounded-lg border border-slate-800 bg-slate-900/60 p-1" role="tablist">
        {(
          [
            { id: "licenses", label: "Licenses" },
            { id: "catalog", label: "Products and keys" },
            { id: "activity", label: "Activity" },
            { id: "tokens", label: "Token check" },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={`rounded-md px-4 py-1.5 text-sm font-medium transition ${
              tab === t.id ? "bg-slate-700 text-white" : "text-slate-400 hover:text-slate-200"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {loadError && <ErrorLine message={loadError} />}

      {loading ? (
        <Skeleton className="h-64 w-full rounded-xl" />
      ) : tab === "licenses" ? (
        <Card className="p-0 overflow-hidden">
          <div className="flex flex-col gap-3 border-b border-slate-800 p-4 sm:flex-row sm:items-center sm:justify-between">
            <SearchInput value={search} onChange={setSearch} placeholder="Search by customer, email, plan or product" className="sm:max-w-sm" />
            <div className="flex flex-wrap gap-2">
              {(["all", "active", "past_due", "canceled", "revoked"] as const).map((s) => (
                <button
                  key={s}
                  onClick={() => setStatusFilter(s)}
                  className={`rounded-full px-3 py-1 text-xs font-medium ring-1 ring-inset transition ${
                    statusFilter === s ? "bg-sky-500/15 text-sky-200 ring-sky-500/40" : "text-slate-400 ring-slate-700 hover:text-slate-200"
                  }`}
                >
                  {s === "all" ? `All (${totalCount})` : `${STATUS_LABEL[s]} (${counts[s]})`}
                </button>
              ))}
            </div>
          </div>

          {licenses.length === 0 && !loadingMore ? (
            <div className="flex flex-col items-center gap-2 px-6 py-16 text-center">
              <FontAwesomeIcon icon={faBoxOpen} className="h-8 w-8 text-slate-600" />
              <p className="font-medium text-slate-200">{filtersActive ? "No licenses match these filters" : "No licenses yet"}</p>
              <p className="max-w-md text-sm text-slate-400">
                {!filtersActive
                  ? "Create a license for a customer, or send one from your billing system. It appears here as soon as it is saved."
                  : "Try a different search or status."}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-800 text-sm">
                <thead className="bg-slate-900/60 text-left text-xs uppercase tracking-wide text-slate-400">
                  <tr>
                    <th className="px-4 py-3 font-medium">Customer</th>
                    <th className="px-4 py-3 font-medium">Product</th>
                    <th className="px-4 py-3 font-medium">Plan</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                    <th className="px-4 py-3 font-medium">Seats</th>
                    <th className="px-4 py-3 font-medium">Period ends</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {licenses.map((l) => (
                    <tr key={l.id} onClick={() => setSelectedId(l.id)} className="cursor-pointer transition hover:bg-slate-800/40">
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-100">{l.customer.externalId}</div>
                        {l.customer.email && <div className="text-xs text-slate-500">{l.customer.email}</div>}
                      </td>
                      <td className="px-4 py-3 text-slate-300">
                        {l.product.name}
                        <div className="text-xs text-slate-500">{l.account.name}</div>
                      </td>
                      <td className="px-4 py-3 text-slate-300">{l.plan}</td>
                      <td className="px-4 py-3"><StatusBadge status={l.status} /></td>
                      <td className="px-4 py-3 text-slate-300">
                        {l.seats_used} of {l.seats}
                      </td>
                      <td className="px-4 py-3 text-slate-300">{formatDate(l.currentPeriodEnd)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {nextCursor && (
            <div className="flex justify-center border-t border-slate-800 p-4">
              <Button variant="outline" onClick={loadMore} disabled={loadingMore}>
                {loadingMore ? "Loading..." : `Load more (${licenses.length} shown)`}
              </Button>
            </div>
          )}
        </Card>
      ) : tab === "catalog" ? (
        <CatalogTab
          accounts={accounts}
          onNewAccount={() => setShowNewAccount(true)}
          onNewProduct={(accountId) => setShowNewProduct(accountId)}
          onNewKey={() => setShowNewKey(true)}
          onRevealed={(k) => setRevealed(k)}
        />
      ) : tab === "activity" ? (
        <ActivityTab accounts={accounts} />
      ) : (
        <TokenCheckTab accounts={accounts} />
      )}

      {selectedId && (
        <LicenseDetailModal
          licenseId={selectedId}
          onClose={() => setSelectedId(null)}
          onChanged={reload}
          onKeyRevealed={(k) => setRevealed(k)}
        />
      )}

      {showNewLicense && (
        <NewLicenseModal
          accounts={accounts}
          onClose={() => setShowNewLicense(false)}
          onSaved={() => { setShowNewLicense(false); reload(); }}
        />
      )}

      {showNewAccount && (
        <NewAccountModal onClose={() => setShowNewAccount(false)} onSaved={() => { setShowNewAccount(false); reload(); }} />
      )}

      {showNewProduct && (
        <NewProductModal
          accounts={accounts}
          defaultAccountId={showNewProduct}
          onClose={() => setShowNewProduct(null)}
          onSaved={() => { setShowNewProduct(null); reload(); }}
        />
      )}

      {showNewKey && (
        <NewApiKeyModal
          accounts={accounts}
          onClose={() => setShowNewKey(false)}
          onCreated={(k) => { setShowNewKey(false); setRevealed(k); }}
        />
      )}

      <KeyReveal revealed={revealed} onClose={() => setRevealed(null)} />
    </div>
  );
}

/* ----------------------------------------------------------------------------------------------
 * Products and keys tab
 * -------------------------------------------------------------------------------------------- */

function CatalogTab({
  accounts,
  onNewAccount,
  onNewProduct,
  onNewKey,
  onRevealed,
}: {
  accounts: Account[];
  onNewAccount: () => void;
  onNewProduct: (accountId: string) => void;
  onNewKey: () => void;
  onRevealed: (k: RevealedKey) => void;
}) {
  if (accounts.length === 0) {
    return (
      <Card className="flex flex-col items-center gap-3 py-16 text-center">
        <FontAwesomeIcon icon={faBuilding} className="h-8 w-8 text-slate-600" />
        <CardTitle>Start with an account</CardTitle>
        <CardDescription className="max-w-md">
          An account groups the products you sell and the keys your systems use. Create one to begin.
        </CardDescription>
        <Button onClick={onNewAccount}>
          <FontAwesomeIcon icon={faPlus} className="mr-2 h-3.5 w-3.5" />
          New account
        </Button>
      </Card>
    );
  }
  return (
    <div className="space-y-6">
      <div className="flex justify-end">
        <Button variant="outline" onClick={onNewKey}>
          <FontAwesomeIcon icon={faKey} className="mr-2 h-3.5 w-3.5" />
          New API key
        </Button>
      </div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {accounts.map((a) => (
          <Card key={a.id} className="space-y-4">
            <div className="flex items-start justify-between gap-4">
              <div>
                <CardTitle>{a.name}</CardTitle>
                <CardDescription>
                  {a.products.length} {a.products.length === 1 ? "product" : "products"} · {a._count.licenses}{" "}
                  {a._count.licenses === 1 ? "license" : "licenses"}
                </CardDescription>
              </div>
              <Button size="sm" variant="outline" onClick={() => onNewProduct(a.id)}>
                <FontAwesomeIcon icon={faPlus} className="mr-2 h-3 w-3" />
                Add product
              </Button>
            </div>
            {a.products.length === 0 ? (
              <p className="text-sm text-slate-500">No products yet. A product is what a customer gets access to.</p>
            ) : (
              <ul className="divide-y divide-slate-800 rounded-lg border border-slate-800">
                {a.products.map((p) => (
                  <li key={p.id} className="flex items-center justify-between px-4 py-3 text-sm">
                    <span className="font-medium text-slate-100">{p.name}</span>
                    <span className="rounded-full bg-slate-800 px-2.5 py-0.5 text-xs text-slate-300">{CHANNEL_LABEL[p.channels]}</span>
                  </li>
                ))}
              </ul>
            )}
            <AccountWebhooks accountId={a.id} onRevealed={onRevealed} />
          </Card>
        ))}
      </div>
    </div>
  );
}

/* ----------------------------------------------------------------------------------------------
 * License detail
 * -------------------------------------------------------------------------------------------- */

function LicenseDetailModal({
  licenseId,
  onClose,
  onChanged,
  onKeyRevealed,
}: {
  licenseId: string;
  onClose: () => void;
  onChanged: () => void;
  onKeyRevealed: (k: RevealedKey) => void;
}) {
  const [detail, setDetail] = useState<LicenseDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<"revoke" | "logout" | null>(null);

  const load = useCallback(async () => {
    try {
      setDetail(await api<LicenseDetail>(`/api/v1/admin/licensing/licenses/${licenseId}`));
    } catch (err) {
      setError((err as Error).message);
    }
  }, [licenseId]);

  useEffect(() => {
    load();
  }, [load]);

  async function run(label: string, fn: () => Promise<void>) {
    setBusy(label);
    setError(null);
    try {
      await fn();
      await load();
      onChanged();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const isActive = detail?.status === "active" || detail?.status === "past_due";

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={detail ? detail.customer.externalId : "License"}
      description={detail ? `${detail.product.name} · ${detail.plan}` : undefined}
      maxWidth="max-w-2xl"
    >
      {!detail ? (
        <Skeleton className="h-48 w-full rounded-lg" />
      ) : (
        <div className="space-y-6">
          <ErrorLine message={error} />

          <dl className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-3">
            <div>
              <dt className="text-slate-500">Status</dt>
              <dd className="mt-1"><StatusBadge status={detail.status} /></dd>
            </div>
            <div>
              <dt className="text-slate-500">Seats</dt>
              <dd className="mt-1 text-slate-100">{detail.devices.filter((d) => d.status === "active").length} of {detail.seats} in use</dd>
            </div>
            <div>
              <dt className="text-slate-500">Period ends</dt>
              <dd className="mt-1 text-slate-100">{formatDate(detail.currentPeriodEnd)}</dd>
            </div>
            <div className="col-span-2 sm:col-span-3">
              <dt className="text-slate-500">Features</dt>
              <dd className="mt-1 flex flex-wrap gap-2">
                {detail.features.length === 0 ? <span className="text-slate-500">None</span> : detail.features.map((f) => (
                  <span key={f} className="rounded-md bg-slate-800 px-2 py-0.5 text-xs text-slate-200">{f}</span>
                ))}
              </dd>
            </div>
          </dl>

          <section className="space-y-3">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-200">
              <FontAwesomeIcon icon={faUsers} className="h-3.5 w-3.5 text-slate-400" />
              Devices
            </h3>
            {detail.devices.length === 0 ? (
              <p className="text-sm text-slate-500">No device has activated this license yet.</p>
            ) : (
              <ul className="divide-y divide-slate-800 rounded-lg border border-slate-800">
                {detail.devices.map((d) => (
                  <li key={d.id} className="flex items-center justify-between gap-4 px-4 py-3 text-sm">
                    <div>
                      <div className="font-medium text-slate-100">{d.label || "Unnamed device"}</div>
                      <div className="text-xs text-slate-500">
                        {[d.platform, d.appVersion && `v${d.appVersion}`].filter(Boolean).join(" · ") || "No details"} · last seen {formatDateTime(d.lastSeenAt)}
                      </div>
                    </div>
                    {d.status === "active" ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        isLoading={busy === `device:${d.id}`}
                        onClick={() => run(`device:${d.id}`, async () => {
                          await api(`/api/v1/admin/licensing/licenses/${licenseId}/devices/${d.id}`, { method: "PATCH", body: { status: "deactivated" } });
                        })}
                      >
                        <FontAwesomeIcon icon={faTrashCan} className="mr-2 h-3 w-3" />
                        Remove seat
                      </Button>
                    ) : (
                      <span className="text-xs text-slate-500">Removed</span>
                    )}
                  </li>
                ))}
              </ul>
            )}
            <p className="text-xs text-slate-500">Removing a seat frees it for another device. The device must activate again with the key.</p>
          </section>

          <section className="space-y-3">
            <h3 className="text-sm font-semibold text-slate-200">Actions</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <ActionCard
                title="Create activation key"
                text="For a new install. The key is shown once; give it to the customer."
                button={
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!isActive}
                    isLoading={busy === "key"}
                    onClick={() => run("key", async () => {
                      const k = await api<{ license_key: string }>(`/api/v1/admin/licensing/licenses/${licenseId}/keys`, { method: "POST" });
                      onKeyRevealed({ title: "Activation key", key: k.license_key, note: "Enter this key in the desktop app to activate a seat." });
                    })}
                  >
                    <FontAwesomeIcon icon={faKey} className="mr-2 h-3 w-3" />
                    Create key
                  </Button>
                }
              />
              <ActionCard
                title="Sign out everywhere"
                text="Signs out every device. Billing is unchanged, and the customer can sign in again."
                button={
                  <Button size="sm" variant="outline" disabled={!isActive} onClick={() => setConfirm("logout")}>
                    <FontAwesomeIcon icon={faRotate} className="mr-2 h-3 w-3" />
                    Sign out all
                  </Button>
                }
              />
              <ActionCard
                title="Revoke license"
                text="Ends access now and removes every seat. It cannot be undone; a new license is needed."
                danger
                button={
                  <Button size="sm" variant="danger" disabled={detail.status === "revoked"} onClick={() => setConfirm("revoke")}>
                    <FontAwesomeIcon icon={faBan} className="mr-2 h-3 w-3" />
                    Revoke
                  </Button>
                }
              />
            </div>
          </section>

          <CustomerEmail
            licenseId={licenseId}
            email={detail.customer.email}
            onSaved={() => { load(); onChanged(); }}
          />

          <AccessTest licenseId={licenseId} features={detail.features} />

          {confirm && (
            <div className="space-y-3 rounded-lg border border-slate-700 bg-slate-900 p-4">
              <p className="text-sm text-slate-200">
                {confirm === "revoke"
                  ? `Revoke ${detail.customer.externalId}'s license? Their app stops working right away.`
                  : `Sign ${detail.customer.externalId} out of every device?`}
              </p>
              <div className="flex justify-end gap-2">
                <Button variant="ghost" size="sm" onClick={() => setConfirm(null)}>Cancel</Button>
                <Button
                  variant={confirm === "revoke" ? "danger" : "primary"}
                  size="sm"
                  isLoading={busy === confirm}
                  onClick={() => run(confirm, async () => {
                    if (confirm === "revoke") {
                      await api(`/api/v1/admin/licensing/licenses/${licenseId}/revocations`, { method: "POST" });
                    } else {
                      await api(`/api/v1/admin/licensing/licenses/${licenseId}/sessions`, { method: "DELETE" });
                    }
                    setConfirm(null);
                  })}
                >
                  {confirm === "revoke" ? "Yes, revoke" : "Yes, sign out all"}
                </Button>
              </div>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}

function ActionCard({ title, text, button, danger }: { title: string; text: string; button: React.ReactNode; danger?: boolean }) {
  return (
    <div className={`flex flex-col justify-between gap-3 rounded-lg border p-4 ${danger ? "border-rose-500/20" : "border-slate-800"}`}>
      <div>
        <p className="text-sm font-medium text-slate-100">{title}</p>
        <p className="mt-1 text-xs text-slate-400">{text}</p>
      </div>
      <div>{button}</div>
    </div>
  );
}

/* ----------------------------------------------------------------------------------------------
 * Create forms
 * -------------------------------------------------------------------------------------------- */

function NewLicenseModal({ accounts, onClose, onSaved }: { accounts: Account[]; onClose: () => void; onSaved: () => void }) {
  const [accountId, setAccountId] = useState(accounts[0]?.id ?? "");
  const account = accounts.find((a) => a.id === accountId);
  const [productId, setProductId] = useState(account?.products[0]?.id ?? "");
  const [customer, setCustomer] = useState("");
  const [email, setEmail] = useState("");
  const [plan, setPlan] = useState("");
  const [features, setFeatures] = useState("");
  const [seats, setSeats] = useState("1");
  const [status, setStatus] = useState<LicenseStatus>("active");
  const [periodEnd, setPeriodEnd] = useState(() => {
    const d = new Date();
    d.setFullYear(d.getFullYear() + 1);
    return d.toISOString().slice(0, 10);
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const products = account?.products ?? [];

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await api("/api/v1/admin/licensing/licenses", {
        body: {
          accountId,
          productId,
          externalCustomerId: customer,
          plan,
          features,
          seats: Number(seats),
          status,
          currentPeriodEnd: new Date(periodEnd).toISOString(),
          ...(email ? { email } : {}),
        },
      });
      onSaved();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal isOpen onClose={onClose} title="New license" description="Grants a customer access to a product. You can also create licenses from your billing system." maxWidth="max-w-xl">
      <form onSubmit={submit} className="space-y-4">
        <ErrorLine message={error} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Account">
            <select className={inputClass} value={accountId} onChange={(e) => { setAccountId(e.target.value); setProductId(accounts.find((a) => a.id === e.target.value)?.products[0]?.id ?? ""); }} required>
              {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </Field>
          <Field label="Product">
            <select className={inputClass} value={productId} onChange={(e) => setProductId(e.target.value)} required disabled={products.length === 0}>
              {products.length === 0 && <option value="">Add a product first</option>}
              {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </Field>
          <Field label="Customer ID" hint="Your ID for this customer, such as user_123.">
            <input className={inputClass} value={customer} onChange={(e) => setCustomer(e.target.value)} required />
          </Field>
          <Field label="Email" hint="Optional. Only shown to admins.">
            <input className={inputClass} type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <Field label="Plan" hint="A label such as pro or team.">
            <input className={inputClass} value={plan} onChange={(e) => setPlan(e.target.value)} required />
          </Field>
          <Field label="Seats" hint="How many devices can activate this license.">
            <input className={inputClass} type="number" min={0} value={seats} onChange={(e) => setSeats(e.target.value)} required />
          </Field>
          <Field label="Features" hint="Comma-separated, such as export, sso.">
            <input className={inputClass} value={features} onChange={(e) => setFeatures(e.target.value)} />
          </Field>
          <Field label="Renews or ends on">
            <input className={inputClass} type="date" value={periodEnd} onChange={(e) => setPeriodEnd(e.target.value)} required />
          </Field>
          <Field label="Status">
            <select className={inputClass} value={status} onChange={(e) => setStatus(e.target.value as LicenseStatus)}>
              <option value="active">Active</option>
              <option value="past_due">Past due</option>
              <option value="canceled">Canceled</option>
              <option value="revoked">Revoked</option>
            </select>
          </Field>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="ghost" type="button" onClick={onClose}>Cancel</Button>
          <Button type="submit" isLoading={saving} disabled={!productId}>Create license</Button>
        </div>
      </form>
    </Modal>
  );
}

function NewAccountModal({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await api("/api/v1/admin/licensing/accounts", { body: { name } });
      onSaved();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }
  return (
    <Modal isOpen onClose={onClose} title="New account" description="A group of products and keys, usually one per business or app publisher.">
      <form onSubmit={submit} className="space-y-4">
        <ErrorLine message={error} />
        <Field label="Name">
          <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} required autoFocus />
        </Field>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" type="button" onClick={onClose}>Cancel</Button>
          <Button type="submit" isLoading={saving}>Create account</Button>
        </div>
      </form>
    </Modal>
  );
}

function NewProductModal({ accounts, defaultAccountId, onClose, onSaved }: { accounts: Account[]; defaultAccountId: string; onClose: () => void; onSaved: () => void }) {
  const [accountId, setAccountId] = useState(defaultAccountId);
  const [name, setName] = useState("");
  const [channels, setChannels] = useState<Product["channels"]>("both");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await api(`/api/v1/admin/licensing/accounts/${accountId}/products`, { body: { name, channels } });
      onSaved();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }
  const options: Array<{ value: Product["channels"]; label: string; text: string }> = [
    { value: "web", label: "Web", text: "Your server checks access before serving a page or API." },
    { value: "desktop", label: "Desktop", text: "An installed app activates with a key." },
    { value: "both", label: "Web and desktop", text: "The same license works in both." },
  ];
  return (
    <Modal isOpen onClose={onClose} title="New product" description="What customers get access to.">
      <form onSubmit={submit} className="space-y-4">
        <ErrorLine message={error} />
        <Field label="Account">
          <select className={inputClass} value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </Field>
        <Field label="Product name">
          <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} required autoFocus />
        </Field>
        <fieldset className="space-y-2">
          <legend className="mb-2 text-sm font-medium text-slate-200">Where it runs</legend>
          {options.map((o) => (
            <label key={o.value} className={`flex cursor-pointer gap-3 rounded-lg border p-3 transition ${channels === o.value ? "border-sky-500/50 bg-sky-500/5" : "border-slate-800 hover:border-slate-700"}`}>
              <input type="radio" name="channel" className="mt-1" checked={channels === o.value} onChange={() => setChannels(o.value)} />
              <span>
                <span className="block text-sm font-medium text-slate-100">{o.label}</span>
                <span className="block text-xs text-slate-400">{o.text}</span>
              </span>
            </label>
          ))}
        </fieldset>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" type="button" onClick={onClose}>Cancel</Button>
          <Button type="submit" isLoading={saving}>Create product</Button>
        </div>
      </form>
    </Modal>
  );
}

function NewApiKeyModal({
  accounts,
  onClose,
  onCreated,
}: {
  accounts: Account[];
  onClose: () => void;
  onCreated: (k: RevealedKey) => void;
}) {
  const [accountId, setAccountId] = useState(accounts[0]?.id ?? "");
  const [kind, setKind] = useState<"secret" | "publishable">("secret");
  const account = accounts.find((a) => a.id === accountId);
  const [productId, setProductId] = useState(account?.products[0]?.id ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const k = await api<{ key: string; kind: string }>(`/api/v1/admin/licensing/accounts/${accountId}/api-keys`, {
        body: { kind, ...(kind === "publishable" ? { productId } : {}) },
      });
      onCreated({
        title: kind === "secret" ? "Secret key" : "Publishable key",
        key: k.key,
        note:
          kind === "secret"
            ? "Keep this on your server only. It creates licenses and checks access."
            : "Safe to ship inside the installed app. It can only activate licenses for its product.",
      });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal isOpen onClose={onClose} title="New API key" description="Keys let your systems call the license service.">
      <form onSubmit={submit} className="space-y-4">
        <ErrorLine message={error} />
        <Field label="Account">
          <select className={inputClass} value={accountId} onChange={(e) => { setAccountId(e.target.value); setProductId(accounts.find((a) => a.id === e.target.value)?.products[0]?.id ?? ""); }}>
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </Field>
        <fieldset className="space-y-2">
          <legend className="mb-2 text-sm font-medium text-slate-200">Type</legend>
          <label className={`flex cursor-pointer gap-3 rounded-lg border p-3 ${kind === "secret" ? "border-sky-500/50 bg-sky-500/5" : "border-slate-800"}`}>
            <input type="radio" name="kind" className="mt-1" checked={kind === "secret"} onChange={() => setKind("secret")} />
            <span>
              <span className="block text-sm font-medium text-slate-100">Secret</span>
              <span className="block text-xs text-slate-400">For your backend. Never put it in a client app.</span>
            </span>
          </label>
          <label className={`flex cursor-pointer gap-3 rounded-lg border p-3 ${kind === "publishable" ? "border-sky-500/50 bg-sky-500/5" : "border-slate-800"}`}>
            <input type="radio" name="kind" className="mt-1" checked={kind === "publishable"} onChange={() => setKind("publishable")} />
            <span>
              <span className="block text-sm font-medium text-slate-100">Publishable</span>
              <span className="block text-xs text-slate-400">For the installed app. Limited to one product.</span>
            </span>
          </label>
        </fieldset>
        {kind === "publishable" && (
          <Field label="Product">
            <select className={inputClass} value={productId} onChange={(e) => setProductId(e.target.value)} required disabled={!account?.products.length}>
              {!account?.products.length && <option value="">Add a product first</option>}
              {account?.products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </Field>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" type="button" onClick={onClose}>Cancel</Button>
          <Button type="submit" isLoading={saving} disabled={kind === "publishable" && !productId}>Create key</Button>
        </div>
      </form>
    </Modal>
  );
}

/* ----------------------------------------------------------------------------------------------
 * Customer email and access test (license detail)
 * -------------------------------------------------------------------------------------------- */

function CustomerEmail({ licenseId, email, onSaved }: { licenseId: string; email: string | null; onSaved: () => void }) {
  const [value, setValue] = useState(email ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      await api(`/api/v1/admin/licensing/licenses/${licenseId}/customer`, { method: "PUT", body: { email: value } });
      setSaved(true);
      onSaved();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="space-y-3">
      <h3 className="text-sm font-semibold text-slate-200">Customer email</h3>
      <form onSubmit={submit} className="flex flex-col gap-2 sm:flex-row">
        <input className={inputClass} type="email" value={value} onChange={(e) => setValue(e.target.value)} placeholder="name@example.com" />
        <Button type="submit" variant="outline" isLoading={saving}>Save</Button>
      </form>
      <ErrorLine message={error} />
      {saved && <p className="text-xs text-emerald-300">Saved.</p>}
    </section>
  );
}

interface AccessResult {
  allowed: boolean;
  reason?: string;
  message?: string;
}

/** Runs the same entitlement check the vendor's backend uses, so admins can test what a customer can do. */
function AccessTest({ licenseId, features }: { licenseId: string; features: string[] }) {
  const [feature, setFeature] = useState("");
  const [result, setResult] = useState<AccessResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(f: string) {
    setBusy(true);
    setError(null);
    try {
      setResult(await api<AccessResult>(`/api/v1/admin/licensing/licenses/${licenseId}/access-checks`, { body: { feature: f || undefined } }));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-3">
      <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-200">
        <FontAwesomeIcon icon={faShieldHalved} className="h-3.5 w-3.5 text-slate-400" />
        Test access
      </h3>
      <p className="text-xs text-slate-500">Checks whether this customer can use the product right now, as the vendor&apos;s backend would.</p>
      <div className="flex flex-col gap-2 sm:flex-row">
        <input
          className={inputClass}
          list={`features-${licenseId}`}
          value={feature}
          onChange={(e) => setFeature(e.target.value)}
          placeholder="Feature (optional)"
        />
        <datalist id={`features-${licenseId}`}>
          {features.map((f) => <option key={f} value={f} />)}
        </datalist>
        <Button variant="outline" isLoading={busy} onClick={() => run(feature.trim())}>Run check</Button>
      </div>
      <ErrorLine message={error} />
      {result && (
        <p className={`rounded-lg border px-3 py-2 text-sm ${result.allowed ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200" : "border-rose-500/30 bg-rose-500/10 text-rose-200"}`}>
          {result.allowed
            ? feature.trim() ? `Allowed: this customer can use “${feature.trim()}”.` : "Allowed: the license is active."
            : result.reason === "feature_not_entitled"
              ? `Not allowed: the license does not include “${feature.trim()}”.`
              : "Not allowed: the license is not active right now."}
        </p>
      )}
    </section>
  );
}

/* ----------------------------------------------------------------------------------------------
 * Webhook endpoints (per account, under Products and keys)
 * -------------------------------------------------------------------------------------------- */

interface Endpoint {
  id: string;
  url: string;
  active: boolean;
  createdAt: string;
}

function AccountWebhooks({ accountId, onRevealed }: { accountId: string; onRevealed: (k: RevealedKey) => void }) {
  const [endpoints, setEndpoints] = useState<Endpoint[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [url, setUrl] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await api<{ endpoints: Endpoint[] }>(`/api/v1/admin/licensing/accounts/${encodeURIComponent(accountId)}/webhook-endpoints`);
      setEndpoints(data.endpoints);
    } catch (err) {
      setError((err as Error).message);
    }
  }, [accountId]);

  useEffect(() => {
    load();
  }, [load]);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const created = await api<{ url: string; secret: string }>(`/api/v1/admin/licensing/accounts/${accountId}/webhook-endpoints`, { body: { url } });
      setAdding(false);
      setUrl("");
      onRevealed({
        title: "Webhook signing secret",
        key: created.secret,
        note: `Use this to verify deliveries to ${created.url}. Each request is signed with HMAC-SHA256 in the Webhook-Signature header.`,
      });
      load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-3 border-t border-slate-800 pt-4">
      <div className="flex items-center justify-between">
        <h4 className="flex items-center gap-2 text-sm font-medium text-slate-200">
          <FontAwesomeIcon icon={faLink} className="h-3.5 w-3.5 text-slate-400" />
          Webhooks
        </h4>
        <Button size="sm" variant="outline" onClick={() => setAdding((v) => !v)}>
          <FontAwesomeIcon icon={faPlus} className="mr-2 h-3 w-3" />
          Add endpoint
        </Button>
      </div>
      <p className="text-xs text-slate-500">We send license changes to these https addresses. Your server checks each signature with the endpoint&apos;s secret.</p>
      <ErrorLine message={error} />
      {adding && (
        <form onSubmit={create} className="flex flex-col gap-2 sm:flex-row">
          <input className={inputClass} type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://example.com/webhooks/licenses" required />
          <Button type="submit" isLoading={saving}>Create</Button>
        </form>
      )}
      {endpoints === null ? (
        <Skeleton className="h-10 w-full rounded-lg" />
      ) : endpoints.length === 0 ? (
        <p className="text-sm text-slate-500">No endpoints yet.</p>
      ) : (
        <ul className="divide-y divide-slate-800 rounded-lg border border-slate-800">
          {endpoints.map((e) => (
            <li key={e.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
              <span className="truncate text-slate-200">{e.url}</span>
              <span className="shrink-0 text-xs text-slate-500">{e.active ? "Active" : "Inactive"} · added {formatDate(e.createdAt)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* ----------------------------------------------------------------------------------------------
 * Activity: outbound webhook deliveries, inbound vendor webhooks and the audit log, per account.
 * Delivery payloads are not shown; the server does not return them.
 * ------------------------------------------------------------------------------------------- */

type ActivityKind = "deliveries" | "inbound" | "audit";
type ActivityItem = { id: string; at: string; type: string; status: string | null; detail: Record<string, unknown> };

const ACTIVITY_LABEL: Record<ActivityKind, string> = {
  deliveries: "Outbound deliveries",
  inbound: "Inbound vendor webhooks",
  audit: "Audit log",
};

const DELIVERY_STYLE: Record<string, string> = {
  delivered: "text-emerald-300",
  retrying: "text-amber-300",
  pending: "text-slate-400",
};

function describeActivity(kind: ActivityKind, d: Record<string, unknown>): string {
  if (kind === "deliveries") {
    const parts = [String(d.url ?? ""), `attempt ${Number(d.attempts ?? 0)}`];
    if (d.last_error) parts.push(String(d.last_error));
    return parts.join(" · ");
  }
  if (kind === "inbound") return `event ${String(d.event_id ?? "")}`;
  const parts: string[] = [];
  if (d.license_id) parts.push(`license ${String(d.license_id)}`);
  if (d.device_id) parts.push(`device ${String(d.device_id)}`);
  if (d.ip) parts.push(`from ${String(d.ip)}`);
  return parts.join(" · ") || "account";
}

function ActivityTab({ accounts }: { accounts: Account[] }) {
  const [accountId, setAccountId] = useState(accounts[0]?.id ?? "");
  const [kind, setKind] = useState<ActivityKind>("deliveries");
  const [items, setItems] = useState<ActivityItem[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestSeq = useRef(0);

  const fetchPage = useCallback(
    async (cursor: string | null, reset: boolean) => {
      if (!accountId) return;
      const id = reset ? ++requestSeq.current : requestSeq.current;
      setLoading(true);
      setError(null);
      try {
        const qs = new URLSearchParams({ limit: "50" });
        if (cursor) qs.set("cursor", cursor);
        const collection = kind === "inbound" ? "inbound-events" : kind === "audit" ? "audit-events" : "deliveries";
        const r = await api<{ items: ActivityItem[]; nextCursor: string | null }>(
          `/api/v1/admin/licensing/accounts/${encodeURIComponent(accountId)}/${collection}?${qs}`
        );
        if (id !== requestSeq.current) return;
        setItems((prev) => (reset ? r.items : [...prev, ...r.items]));
        setNextCursor(r.nextCursor);
      } catch (err) {
        if (id === requestSeq.current) setError((err as Error).message);
      } finally {
        if (id === requestSeq.current) setLoading(false);
      }
    },
    [accountId, kind]
  );

  useEffect(() => {
    fetchPage(null, true);
  }, [fetchPage]);

  return (
    <Card className="p-0 overflow-hidden">
      <div className="flex flex-col gap-3 border-b border-slate-800 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-col gap-3 sm:flex-row">
          <select className={`${inputClass} sm:w-64`} value={accountId} onChange={(e) => setAccountId(e.target.value)} aria-label="Account">
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>{a.name}</option>
            ))}
          </select>
          <select className={`${inputClass} sm:w-56`} value={kind} onChange={(e) => setKind(e.target.value as ActivityKind)} aria-label="Activity type">
            {(Object.keys(ACTIVITY_LABEL) as ActivityKind[]).map((k) => (
              <option key={k} value={k}>{ACTIVITY_LABEL[k]}</option>
            ))}
          </select>
        </div>
        <Button variant="outline" onClick={() => fetchPage(null, true)} disabled={loading}>
          <FontAwesomeIcon icon={faRotate} className="mr-2 h-3.5 w-3.5" />
          Refresh
        </Button>
      </div>

      {error && <div className="p-4"><ErrorLine message={error} /></div>}

      {accounts.length === 0 ? (
        <div className="px-6 py-16 text-center text-sm text-slate-400">Create an account first. Activity is recorded per account.</div>
      ) : items.length === 0 && !loading ? (
        <div className="flex flex-col items-center gap-2 px-6 py-16 text-center">
          <FontAwesomeIcon icon={faBoxOpen} className="h-8 w-8 text-slate-600" />
          <p className="font-medium text-slate-200">Nothing here yet</p>
          <p className="max-w-md text-sm text-slate-400">
            {kind === "deliveries" && "Outbound webhooks appear here once a license changes and an endpoint is set up."}
            {kind === "inbound" && "Vendor webhooks appear here once a signed event is received."}
            {kind === "audit" && "Activations, refreshes and admin changes appear here."}
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-800 text-sm">
            <thead className="bg-slate-900/60 text-left text-xs uppercase tracking-wide text-slate-400">
              <tr>
                <th className="px-4 py-3 font-medium">When</th>
                <th className="px-4 py-3 font-medium">Event</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {items.map((i) => (
                <tr key={i.id}>
                  <td className="whitespace-nowrap px-4 py-3 text-slate-300">{new Date(i.at).toLocaleString()}</td>
                  <td className="px-4 py-3 font-mono text-xs text-slate-200">{i.type}</td>
                  <td className={`px-4 py-3 text-xs font-medium ${i.status ? DELIVERY_STYLE[i.status] ?? "text-slate-400" : "text-slate-500"}`}>{i.status ?? "—"}</td>
                  <td className="max-w-xl break-all px-4 py-3 text-xs text-slate-400">{describeActivity(kind, i.detail)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {nextCursor && (
        <div className="flex justify-center border-t border-slate-800 p-4">
          <Button variant="outline" onClick={() => fetchPage(nextCursor, false)} disabled={loading}>
            {loading ? "Loading..." : `Load more (${items.length} shown)`}
          </Button>
        </div>
      )}
    </Card>
  );
}

/* ----------------------------------------------------------------------------------------------
 * Token check: paste an entitlement token and see whether it is good for an account right now.
 * The token is cleared from the box after the check and is never stored.
 * ------------------------------------------------------------------------------------------- */

function TokenCheckTab({ accounts }: { accounts: Account[] }) {
  const [accountId, setAccountId] = useState(accounts[0]?.id ?? "");
  const [token, setToken] = useState("");
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState<unknown>(null);
  const [error, setError] = useState<string | null>(null);

  async function check(e: React.FormEvent) {
    e.preventDefault();
    setChecking(true);
    setError(null);
    setResult(null);
    const value = token.trim();
    setToken("");
    try {
      setResult(await api<unknown>("/api/v1/admin/licensing/token-introspections", { body: { accountId, entitlement: value } }));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setChecking(false);
    }
  }

  return (
    <Card className="space-y-5 p-6">
      <div>
        <CardTitle>Check an entitlement token</CardTitle>
        <CardDescription>
          Paste a token a customer&apos;s app sent. It is checked for signature, product, expiry, seat and license state, the same way the app would check it. Nothing is stored, and the box is cleared after each check.
        </CardDescription>
      </div>
      <form onSubmit={check} className="space-y-4">
        <Field label="Account">
          <select className={inputClass} value={accountId} onChange={(e) => setAccountId(e.target.value)} required>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>{a.name}</option>
            ))}
          </select>
        </Field>
        <Field label="Entitlement token">
          <textarea className={`${inputClass} min-h-28 font-mono text-xs`} value={token} onChange={(e) => setToken(e.target.value)} required spellCheck={false} autoComplete="off" />
        </Field>
        <div className="flex justify-end">
          <Button type="submit" disabled={checking || !accountId || !token.trim()}>
            {checking ? "Checking..." : "Check token"}
          </Button>
        </div>
      </form>
      <ErrorLine message={error} />
      {result !== null && (
        <div className="space-y-2">
          <p className="text-sm font-medium text-emerald-300">The token is good for this account.</p>
          <pre className="overflow-x-auto rounded-lg bg-slate-950 p-4 text-xs text-slate-300">{JSON.stringify(result, null, 2)}</pre>
        </div>
      )}
    </Card>
  );
}
