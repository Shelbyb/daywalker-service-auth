import type { ReactNode } from "react";
import Link from "next/link";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faBook,
  faCode,
  faFileCode,
  faGear,
  faKey,
  faRocket,
  faShieldHalved,
  faWrench,
  type IconDefinition,
} from "@fortawesome/free-solid-svg-icons";
import { BrandLogo } from "@/components/brand/BrandLogo";
import { docNavigation, type DocGroup } from "@/lib/docs/pages";

/** Each group gets an icon and an accent colour so the docs aren't a wall of grey. */
export const GROUP_STYLE: Record<DocGroup, { icon: IconDefinition; color: string }> = {
  "Getting started": { icon: faRocket, color: "#818cf8" },
  "Token validation": { icon: faShieldHalved, color: "#34d399" },
  Authentication: { icon: faKey, color: "#fbbf24" },
  Operations: { icon: faWrench, color: "#f472b6" },
};

export const tint = (color: string, pct: number) => `color-mix(in srgb, ${color} ${pct}%, transparent)`;

/** Deep link into Swagger UI for a tag (e.g. "Token Validation"). */
export const swaggerHref = (tag?: string) => (tag ? `/docs/api#/${encodeURIComponent(tag)}` : "/docs/api");

function DocsNav({ active }: { active?: string }) {
  return (
    <nav aria-label="Docs" className="space-y-6 text-sm">
      {docNavigation().map(({ group, pages }) => {
        const { icon, color } = GROUP_STYLE[group];
        return (
          <div key={group}>
            <p className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
              <span className="grid h-5 w-5 place-items-center rounded-md" style={{ background: tint(color, 16), color }}>
                <FontAwesomeIcon icon={icon} className="h-3 w-3" />
              </span>
              {group}
            </p>
            <ul className="space-y-0.5">
              {pages.map((p) => (
                <li key={p.slug}>
                  <Link
                    href={`/docs/${p.slug}`}
                    aria-current={p.slug === active ? "page" : undefined}
                    style={p.slug === active ? { background: tint(color, 12), borderColor: color } : undefined}
                    className={`block rounded-md border-l-2 px-2.5 py-1 transition hover:bg-slate-800 hover:text-white ${
                      p.slug === active ? "font-medium text-white" : "border-transparent text-slate-400"
                    }`}
                  >
                    {p.title}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
      <div>
        <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">Reference</p>
        <Link href="/docs/api" className="flex items-center gap-1.5 rounded-md px-2 py-1 text-slate-400 transition hover:bg-slate-800 hover:text-white">
          <FontAwesomeIcon icon={faCode} className="h-3.5 w-3.5" /> Swagger UI (all endpoints)
        </Link>
        <a href="/api/docs" className="flex items-center gap-1.5 rounded-md px-2 py-1 text-slate-400 transition hover:bg-slate-800 hover:text-white">
          <FontAwesomeIcon icon={faFileCode} className="h-3.5 w-3.5" /> OpenAPI JSON
        </a>
      </div>
    </nav>
  );
}

/** Chrome for the user docs: header, a sidebar of every page (a disclosure on small screens) and the content. */
export function DocsShell({ active, children }: { active?: string; children: ReactNode }) {
  return (
    <div className="relative flex min-h-[calc(100vh-4rem)] flex-col bg-slate-950 text-slate-100">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-80"
        style={{
          background: `radial-gradient(60% 100% at 20% 0%, ${tint("#6366f1", 18)}, transparent), radial-gradient(40% 80% at 90% 0%, ${tint("#34d399", 10)}, transparent)`,
        }}
      />
      <header className="relative z-10 border-b border-slate-800 bg-slate-950/80 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-7xl items-center gap-4 px-4 sm:px-6">
          <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight">
            <BrandLogo size={28} />
            Daywalker
          </Link>
          <Link href="/docs" className="flex items-center gap-1.5 text-sm text-slate-400 hover:text-white">
            <FontAwesomeIcon icon={faBook} className="h-3.5 w-3.5" /> Docs
          </Link>
          <Link href="/docs/api" className="hidden items-center gap-1.5 text-sm text-slate-400 hover:text-white sm:flex">
            <FontAwesomeIcon icon={faGear} className="h-3.5 w-3.5" /> API reference
          </Link>
          <div className="ml-auto flex items-center gap-3 text-sm">
            <Link href="/login" className="text-slate-400 hover:text-white">
              Sign in
            </Link>
            <Link href="/" className="rounded-lg bg-indigo-600 px-3 py-1.5 font-medium text-white hover:bg-indigo-500">
              Dashboard
            </Link>
          </div>
        </div>
      </header>
      <div className="relative mx-auto flex w-full max-w-7xl flex-1 gap-10 px-4 py-8 sm:px-6">
        <aside className="hidden w-60 shrink-0 lg:block">
          <div className="sticky top-20 max-h-[calc(100vh-6rem)] overflow-y-auto pb-8">
            <DocsNav active={active} />
          </div>
        </aside>
        <div className="min-w-0 flex-1">
          <details className="mb-6 rounded-lg border border-slate-800 bg-slate-900 lg:hidden">
            <summary className="cursor-pointer px-3 py-2 text-sm font-medium">Browse the docs</summary>
            <div className="border-t border-slate-800 p-3">
              <DocsNav active={active} />
            </div>
          </details>
          {children}
        </div>
      </div>
    </div>
  );
}
