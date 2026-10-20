import type { Metadata } from "next";
import Link from "next/link";
import { BrandLogo } from "@/components/brand/BrandLogo";
import { StatusGrid } from "@/components/status/StatusGrid";
import { getPublicStatus } from "@/lib/integrations/public-status";

export const metadata: Metadata = {
  title: "Status",
  description: "Current operational status of the Daywalker authentication platform.",
};

/** Checks behind this are cached for 60s; re-render every 30s so the page tracks them. */
export const revalidate = 30;

export default async function StatusPage() {
  const status = await getPublicStatus();

  return (
    <main className="mx-auto max-w-3xl px-4 py-16">
      <header className="mb-10 flex items-center gap-3">
        <BrandLogo size={40} priority />
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-white">Platform status</h1>
          <p className="text-sm text-slate-400">Live health of the services your integration depends on.</p>
        </div>
      </header>

      <StatusGrid status={status} />

      <p className="mt-10 text-sm text-slate-400">
        Seeing failures that are not explained here? Work through{" "}
        <Link href="/docs/troubleshooting" className="text-indigo-400 hover:text-indigo-300">
          Troubleshooting
        </Link>{" "}
        and the{" "}
        <Link href="/docs/error-codes" className="text-indigo-400 hover:text-indigo-300">
          error code reference
        </Link>
        . The machine-readable version of this page is{" "}
        <code className="rounded bg-slate-800 px-1.5 py-0.5 text-xs text-slate-200">GET /api/v1/status</code>.
      </p>
    </main>
  );
}
