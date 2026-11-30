import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { OrcidBadge } from "@/components/auth/OrcidBadge";
import { Pill } from "@/components/ui/Pill";
import { journal } from "@/config/journal";
import { getAuthorArticles, getPublicAuthor } from "@/lib/authors/queries";
import { siteUrl } from "@/lib/env";
import { breadcrumbLd, ldJson, metaDescription } from "@/lib/seo/jsonld";

type Props = { params: Promise<{ handle: string }> };
const fmt = (d: string) => new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { handle } = await params;
  const a = await getPublicAuthor(handle);
  if (!a) return { title: "Author not found", robots: { index: false } };
  const desc = a.bio ? metaDescription(a.bio) : metaDescription(`${a.full_name}${a.affiliation ? `, ${a.affiliation}` : ""} — papers and profile in ${journal.fullTitle}.`);
  return { title: a.full_name, description: desc, alternates: { canonical: `/authors/${a.handle}` }, openGraph: { type: "profile", title: a.full_name, description: desc } };
}

export default async function AuthorPage({ params }: Props) {
  const { handle } = await params;
  const a = await getPublicAuthor(handle);
  if (!a) notFound();
  const papers = await getAuthorArticles(a.handle);
  const url = `${siteUrl()}/authors/${a.handle}`;
  const ld = [
    {
      "@context": "https://schema.org",
      "@type": "ProfilePage",
      url,
      mainEntity: {
        "@type": "Person",
        name: a.full_name,
        url,
        ...(a.bio ? { description: a.bio } : {}),
        ...(a.affiliation ? { affiliation: { "@type": "Organization", name: a.affiliation, ...(a.affiliation_ror ? { sameAs: a.affiliation_ror } : {}) } } : {}),
        ...(a.orcid ? { sameAs: [`https://orcid.org/${a.orcid}`] } : {}),
        ...(a.board_title ? { jobTitle: `${a.board_title}, ${journal.name}` } : {}),
      },
    },
    breadcrumbLd([["Home", "/"], ["Archive", "/archive"], [a.full_name, `/authors/${a.handle}`]]),
  ];
  const initials = a.full_name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("");
  return (
    <section className="container-page pt-2">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: ldJson(ld) }} />
      <nav aria-label="Breadcrumb" className="text-xs text-muted">
        <ol className="flex flex-wrap gap-1.5">
          <li><Link href="/" className="hover:text-teal-deep">Home</Link> /</li>
          <li><Link href="/archive" className="hover:text-teal-deep">Archive</Link> /</li>
          <li aria-current="page">{a.full_name}</li>
        </ol>
      </nav>
      <div className="mt-4 grid items-start gap-5 lg:grid-cols-[340px_minmax(0,1fr)]">
        <header className="rounded-[32px] bg-surface p-7">
          <span aria-hidden="true" className="flex size-16 items-center justify-center rounded-full bg-seafoam text-lg font-extrabold">{initials}</span>
          <h1 className="mt-4 text-[clamp(28px,3.4vw,38px)] font-extrabold leading-[1.05] tracking-[-0.035em]">{a.full_name}</h1>
          {a.board_title && <Pill tone="lime" className="mt-3">{a.board_title}</Pill>}
          {a.affiliation && <p className="mt-3 text-sm text-ink-soft">{a.affiliation}</p>}
          {a.orcid && <OrcidBadge orcid={a.orcid} className="mt-2" />}
          {a.bio && <p className="mt-5 whitespace-pre-line font-serif text-[16px] leading-relaxed text-ink-soft">{a.bio}</p>}
        </header>
        <section aria-labelledby="papers" className="rounded-[32px] bg-surface p-[clamp(22px,3vw,36px)]">
          <h2 id="papers" className="text-xl font-extrabold tracking-[-0.02em]">
            Papers in {journal.name} <span className="font-mono text-sm font-normal text-muted">{papers.length}</span>
          </h2>
          {papers.length === 0 ? (
            <p className="mt-4 text-sm text-muted">No published papers yet.</p>
          ) : (
            <ol className="mt-4 flex flex-col gap-2.5">
              {papers.map((p) => (
                <li key={p.slug}>
                  <Link href={`/articles/${p.slug}`} className="group flex flex-col gap-1 rounded-[20px] bg-bg px-5 py-4 transition-colors hover:bg-line">
                    <span className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-muted">
                      Paper {p.paper_no} · {fmt(p.published_at)}
                      {p.discipline && <span>· {p.discipline}</span>}
                      {p.withdrawn && <Pill tone="pink" size="xs">Withdrawn</Pill>}
                    </span>
                    <span className="font-bold leading-snug group-hover:underline">{p.title}</span>
                  </Link>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>
    </section>
  );
}
