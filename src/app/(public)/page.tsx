import { AdSlot } from "@/components/ads/AdSlot";
import { ArchivePreview } from "@/components/landing/ArchivePreview";
import { Disciplines } from "@/components/landing/Disciplines";
import { DisciplineTicker } from "@/components/landing/DisciplineTicker";
import { Guidelines } from "@/components/landing/Guidelines";
import { Hero } from "@/components/landing/Hero";
import { Indexing } from "@/components/landing/Indexing";
import { JoinCta } from "@/components/landing/JoinCta";
import { LatestResearch } from "@/components/landing/LatestResearch";
import { getUser } from "@/lib/auth/session";
import type { Metadata } from "next";
import { journal } from "@/config/journal";
import { siteUrl } from "@/lib/env";
import { getHomeData, getLikedIds } from "@/lib/home/queries";

export const metadata: Metadata = { alternates: { canonical: "/" } };

export default async function HomePage() {
  const [home, user] = await Promise.all([getHomeData(), getUser()]);
  const liked = user && home.latest ? await getLikedIds(home.latest.flatMap((p) => (p.articleId ? [p.articleId] : []))) : new Set<string>();
  const latest = home.latest?.map((p) => ({ ...p, liked: !!p.articleId && liked.has(p.articleId) }));
  const site = siteUrl();
  const issn = journal.issn.startsWith("[") ? undefined : journal.issn;
  // Periodical + site search (Google can show a search box for the archive).
  const jsonLd = [
    {
      "@context": "https://schema.org",
      "@type": "Periodical",
      name: journal.fullTitle,
      alternateName: journal.name,
      description: journal.description,
      url: site,
      ...(issn ? { issn } : {}),
      ...(journal.publisher.startsWith("[") ? {} : { publisher: { "@type": "Organization", name: journal.publisher } }),
    },
    {
      "@context": "https://schema.org",
      "@type": "WebSite",
      name: journal.name,
      url: site,
      potentialAction: { "@type": "SearchAction", target: { "@type": "EntryPoint", urlTemplate: `${site}/archive?q={search_term_string}` }, "query-input": "required name=search_term_string" },
    },
  ];
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />
      <Hero featured={home.featured ?? undefined} />
      <DisciplineTicker />
      <LatestResearch papers={latest} signedIn={!!user} />
      <Disciplines />
      <AdSlot placement="landing-mid" className="container-page pt-16" />
      <ArchivePreview issues={home.issues ?? undefined} />
      <Guidelines />
      <Indexing />
      <JoinCta />
    </>
  );
}
