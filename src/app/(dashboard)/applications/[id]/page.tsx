"use client";

import { use, useEffect, useState } from "react";
import Link from "next/link";
import { StorefrontEditor } from "@/components/storefront/StorefrontEditor";

/**
 * One application: its name, where its pages live, and the storefront editor embedded below.
 * This is the place to customize, preview and publish the application's pages.
 */
export default function ApplicationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [name, setName] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch(`/api/v1/applications/${id}`, { credentials: "same-origin" })
      .then(async (res) => {
        const body = await res.json().catch(() => null);
        if (!res.ok) throw new Error(body?.message ?? "Could not load the application");
        setName(body.application?.name ?? body.name ?? "Application");
      })
      .catch((err: Error) => setError(err.message));
  }, [id]);

  return (
    <div className="space-y-2">
      <div className="px-6 pt-6">
        <Link href="/pages" className="text-sm text-slate-400 hover:text-slate-200">← All pages</Link>
        <h1 className="mt-2 text-2xl font-semibold text-white">{name ?? (error ? "Application" : "Loading…")}</h1>
        {error && <p className="text-sm text-red-400">{error}</p>}
        <div className="mt-3 flex gap-2 text-sm">
          <Link href={`/applications/${id}/preview`} target="_blank" className="rounded-lg border border-slate-700 px-3 py-2 text-slate-200 hover:bg-slate-800">
            Open draft preview
          </Link>
        </div>
      </div>
      <StorefrontEditor id={id} />
    </div>
  );
}
