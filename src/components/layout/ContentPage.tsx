import Link from "next/link";
import type { ReactNode } from "react";
import { breadcrumbLd, ldJson } from "@/lib/seo/jsonld";

/**
 * Long-form public page (about, guidelines, policies): visible breadcrumbs + BreadcrumbList
 * JSON-LD, one H1, readable prose, optional "On this page" list.
 */
export function ContentPage({
  crumbs,
  eyebrow,
  title,
  intro,
  sections,
  children,
  aside,
}: {
  crumbs: [string, string][];
  eyebrow: string;
  title: string;
  intro?: ReactNode;
  sections?: { id: string; label: string }[];
  children: ReactNode;
  aside?: ReactNode;
}) {
  return (
    <section className="container-page pt-2">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: ldJson(breadcrumbLd(crumbs)) }} />
      <nav aria-label="Breadcrumb" className="text-xs text-muted">
        <ol className="flex flex-wrap gap-1.5">
          {crumbs.map(([label, href], i) => (
            <li key={href} className="flex gap-1.5">
              {i < crumbs.length - 1 ? (
                <>
                  <Link href={href} className="hover:text-teal-deep">{label}</Link>
                  <span aria-hidden="true">/</span>
                </>
              ) : (
                <span aria-current="page">{label}</span>
              )}
            </li>
          ))}
        </ol>
      </nav>
      <div className="mt-4 grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_280px]">
        <article className="min-w-0 rounded-[32px] bg-surface p-[clamp(24px,5vw,60px)]">
          <p className="eyebrow text-muted">{eyebrow}</p>
          <h1 className="mt-3.5 text-[clamp(34px,4.4vw,52px)] font-extrabold leading-[1.02] tracking-[-0.045em]">{title}</h1>
          {intro && <div className="mt-4 max-w-2xl text-[17px] leading-relaxed text-ink-soft">{intro}</div>}
          <div className="content-prose mt-8 max-w-[720px]">{children}</div>
        </article>
        {(sections?.length || aside) && (
          <aside className="flex min-w-0 flex-col gap-4 lg:sticky lg:top-5">
            {sections && sections.length > 0 && (
              <nav aria-label="On this page" className="rounded-[28px] bg-surface p-5">
                <p className="text-sm font-extrabold">On this page</p>
                <ol className="mt-2 flex flex-col gap-0.5 text-[13px]">
                  {sections.map((s) => (
                    <li key={s.id}>
                      <a href={`#${s.id}`} className="flex min-h-11 items-center rounded-[12px] px-3 hover:bg-bg">{s.label}</a>
                    </li>
                  ))}
                </ol>
              </nav>
            )}
            {aside}
          </aside>
        )}
      </div>
    </section>
  );
}
