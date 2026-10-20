import type { Metadata } from "next";
import Link from "next/link";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faArrowRight, faCode } from "@fortawesome/free-solid-svg-icons";
import { DocsShell, GROUP_STYLE, swaggerHref, tint } from "@/components/docs/DocsShell";
import { docNavigation } from "@/lib/docs/pages";


export const metadata: Metadata = {
  title: "Docs | Daywalker",
  description: "Guides for issuing, validating and securing Daywalker API tokens, plus the full API reference.",
};

export default function DocsIndex() {
  return (
    <DocsShell>
      <header className="border-b border-slate-800 pb-8">
        <h1 className="bg-gradient-to-r from-indigo-400 to-emerald-400 bg-clip-text text-4xl font-bold tracking-tight text-transparent sm:text-5xl">
          Daywalker documentation
        </h1>
        <p className="mt-3 max-w-2xl text-slate-400">
          Issue tokens, validate them from your services, and look up the details when something doesn&apos;t behave.
        </p>
        <div className="mt-5 flex flex-wrap gap-3 text-sm">
          <Link href="/docs/getting-started" className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 font-medium text-white hover:bg-indigo-500">
            Get started <FontAwesomeIcon icon={faArrowRight} className="h-3 w-3" />
          </Link>
          <Link href="/docs/api" className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-2 text-slate-200 hover:bg-slate-800">
            <FontAwesomeIcon icon={faCode} className="h-3.5 w-3.5" /> Full API reference (Swagger)
          </Link>
        </div>
      </header>

      <div className="mt-8 space-y-10">
        {docNavigation().map(({ group, pages }) => {
          const { icon, color } = GROUP_STYLE[group];
          return (
            <section key={group}>
              <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-slate-400">
                <span className="grid h-6 w-6 place-items-center rounded-md" style={{ background: tint(color, 16), color }}>
                  <FontAwesomeIcon icon={icon} className="h-3 w-3" />
                </span>
                {group}
              </h2>
              <div className="grid gap-3 sm:grid-cols-2">
                {pages.map((p) => (
                  <div key={p.slug} className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 transition hover:border-slate-600" style={{ borderTopColor: tint(color, 60) }}>
                    <Link href={`/docs/${p.slug}`} className="font-semibold text-white hover:underline">
                      {p.title}
                    </Link>
                    <p className="mt-1 text-sm text-slate-400">{p.description}</p>
                    {p.apiTag && (
                      <Link href={swaggerHref(p.apiTag)} className="mt-3 inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-white">
                        <FontAwesomeIcon icon={faCode} className="h-3 w-3 text-indigo-400" /> Swagger: {p.apiTag}
                      </Link>
                    )}
                  </div>
                ))}
              </div>
            </section>
          );
        })}
      </div>
    </DocsShell>
  );
}
