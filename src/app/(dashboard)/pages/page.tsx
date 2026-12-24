"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Card, CardHeader, CardTitle, CardDescription } from "@/components/ui/Card";

type PageRow = {
  id: string;
  uuid: string;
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
        <h1 className="text-2xl font-semibold text-white">Pages</h1>
        <p className="text-sm text-slate-400">
          Each application&apos;s hosted storefront. Open one to preview it, customize it, or connect your own domain.
        </p>
      </div>

      {error && <p className="text-sm text-red-400">{error}</p>}
      {!error && pages === null && <p className="text-sm text-slate-400">Loading…</p>}
      {pages && pages.length === 0 && (
        <Card>
          <CardHeader>
            <CardTitle>No pages yet</CardTitle>
            <CardDescription>Create an application and its pages appear here.</CardDescription>
          </CardHeader>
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
                href={`/store/${page.uuid}`}
                target="_blank"
                rel="noreferrer"
                className="rounded-lg border border-slate-700 px-3 py-2 text-sm font-medium text-slate-200 hover:bg-slate-800"
              >
                Preview
              </a>
              <Link
                href={`/applications/${page.id}/storefront`}
                className="rounded-lg bg-indigo-600 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-500"
              >
                Customize
              </Link>
            </div>
          </div>
        </Card>
      ))}
    </div>
  );
}
