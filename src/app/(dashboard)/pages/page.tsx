"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/Button";
import { CreateApplicationDialog } from "@/components/applications/CreateApplicationDialog";
import { Card, CardHeader, CardTitle, CardDescription } from "@/components/ui/Card";

type PageRow = {
  id: string;
  name: string;
  hostedSlug: string | null;
  customDomain: string | null;
  customDomainStatus: string | null;
};

const STATUS_LABEL: Record<string, string> = {
  PENDING: "Waiting for DNS",
  VERIFIED: "Verified, certificate pending",
  ACTIVE: "Live",
};

/**
 * Every application's hosted pages: the generated address, any custom domain, and a link into the
 * editor, where the pages are previewed and customized.
 */
export default function PagesListPage() {
  const [pages, setPages] = useState<PageRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  // The dashboard links here with ?new=1 to open the create dialog straight away
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("new") === "1") setCreating(true);
  }, []);

  useEffect(() => {
    fetch("/api/v1/applications", { credentials: "same-origin" })
      .then(async (res) => {
        const body = await res.json().catch(() => null);
        if (!res.ok) throw new Error(body?.message ?? "Could not load your pages");
        setPages(body.applications as PageRow[]);
      })
      .catch((err: Error) => setError(err.message));
  }, []);

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-6">
      <div>
        <div className="flex items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold text-white">Applications and pages</h1>
            <p className="text-sm text-slate-400">
              Each application&apos;s hosted storefront. Open one to preview it, customize it, or connect your own domain.
            </p>
          </div>
          <Button onClick={() => setCreating(true)}>New application</Button>
        </div>
      </div>
      <CreateApplicationDialog isOpen={creating} onClose={() => setCreating(false)} />

      {error && <p className="text-sm text-red-400">{error}</p>}
      {!error && pages === null && <p className="text-sm text-slate-400">Loading…</p>}
      {pages && pages.length === 0 && (
        <Card>
          <CardHeader>
            <CardTitle>No applications yet</CardTitle>
            <CardDescription>Create an application to get its storefront and hosted address.</CardDescription>
          </CardHeader>
          <div className="p-4">
            <Button onClick={() => setCreating(true)}>New application</Button>
          </div>
        </Card>
      )}

      {pages?.map((page) => (
        <Card key={page.id}>
          <div className="flex flex-wrap items-center justify-between gap-4 p-4">
            <div className="min-w-0 space-y-1">
              <div className="font-medium text-white">{page.name}</div>
              {page.hostedSlug ? (
                <div className="break-all font-mono text-xs text-slate-400">
                  {page.hostedSlug}.daywalker.host
                </div>
              ) : (
                <div className="text-xs text-slate-500">Address assigned when you first open the page</div>
              )}
              {page.customDomain && (
                <div className="text-xs text-slate-400">
                  {page.customDomain} · {STATUS_LABEL[page.customDomainStatus ?? ""] ?? "Not set up"}
                </div>
              )}
            </div>
            <div className="flex gap-2">
              <a
                href={`/applications/${page.id}/preview`}
                target="_blank"
                rel="noreferrer"
                className="rounded-lg border border-slate-700 px-3 py-2 text-sm font-medium text-slate-200 hover:bg-slate-800"
              >
                Preview
              </a>
              <Link
                href={`/applications/${page.id}`}
                className="rounded-lg bg-indigo-600 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-500"
              >
                Open
              </Link>
            </div>
          </div>
        </Card>
      ))}
    </div>
  );
}
