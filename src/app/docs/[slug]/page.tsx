import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faArrowLeft, faArrowRight, faCode } from "@fortawesome/free-solid-svg-icons";
import { DocsShell, GROUP_STYLE, swaggerHref, tint } from "@/components/docs/DocsShell";
import { Markdown } from "@/lib/docs/markdown";
import { DOC_PAGES, docNeighbors, docSections, getDocPage } from "@/lib/docs/pages";


export function generateStaticParams() {
  return DOC_PAGES.map((p) => ({ slug: p.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const page = getDocPage((await params).slug);
  return page ? { title: `${page.title} | Daywalker Docs`, description: page.description } : {};
}

export default async function DocPageView({ params }: { params: Promise<{ slug: string }> }) {
  const page = getDocPage((await params).slug);
  if (!page) notFound();
  const sections = docSections(page);
  const { prev, next } = docNeighbors(page.slug);
  const { icon, color } = GROUP_STYLE[page.group];

  return (
    <DocsShell active={page.slug}>
      <div className="flex gap-10">
        <article className="min-w-0 max-w-3xl flex-1">
          <p className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold" style={{ background: tint(color, 14), color }}>
            <FontAwesomeIcon icon={icon} className="h-3 w-3" /> {page.group}
          </p>
          <h1 className="mt-3 text-4xl font-bold tracking-tight">{page.title}</h1>
          <p className="mt-3 border-l-2 pl-4 text-lg text-slate-400" style={{ borderColor: color }}>
            {page.description}
          </p>
          <Link
            href={swaggerHref(page.apiTag)}
            className="mt-4 inline-flex items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-400 transition hover:bg-slate-800 hover:text-white"
          >
            <FontAwesomeIcon icon={faCode} className="h-3 w-3 text-indigo-400" /> Swagger: {page.apiTag ?? "all endpoints"}
          </Link>
          <div className="mt-8">
            <Markdown source={page.body} />
          </div>
          <nav aria-label="Previous and next" className="mt-12 grid gap-3 border-t border-slate-800 pt-6 sm:grid-cols-2">
            {prev ? (
              <Link href={`/docs/${prev.slug}`} className="rounded-lg border border-slate-800 p-3 transition hover:bg-slate-900">
                <span className="flex items-center gap-1 text-xs text-slate-400">
                  <FontAwesomeIcon icon={faArrowLeft} className="h-2.5 w-2.5" /> Previous
                </span>
                <span className="font-medium">{prev.title}</span>
              </Link>
            ) : (
              <span />
            )}
            {next && (
              <Link href={`/docs/${next.slug}`} className="rounded-lg border border-slate-800 p-3 text-right transition hover:bg-slate-900">
                <span className="flex items-center justify-end gap-1 text-xs text-slate-400">
                  Next <FontAwesomeIcon icon={faArrowRight} className="h-2.5 w-2.5" />
                </span>
                <span className="font-medium">{next.title}</span>
              </Link>
            )}
          </nav>
        </article>
        {sections.length > 1 && (
          <aside className="hidden w-48 shrink-0 xl:block">
            <nav aria-label="On this page" className="sticky top-20 text-sm">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">On this page</p>
              <ul className="space-y-1">
                {sections.map((s) => (
                  <li key={s.id}>
                    <a href={`#${s.id}`} className="block border-l-2 border-slate-800 pl-3 text-slate-400 transition hover:border-indigo-400 hover:text-white">
                      {s.title}
                    </a>
                  </li>
                ))}
              </ul>
            </nav>
          </aside>
        )}
      </div>
    </DocsShell>
  );
}
