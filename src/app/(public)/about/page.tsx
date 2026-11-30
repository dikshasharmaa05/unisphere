import type { Metadata } from "next";
import Link from "next/link";
import { ContentPage } from "@/components/layout/ContentPage";
import { journal } from "@/config/journal";
import { getJournalFacts } from "@/lib/journal/facts";
import { ARTICLE_TYPES } from "@/lib/submissions/labels";

export const metadata: Metadata = {
  title: "About the journal",
  description: `About ${journal.name}: aims and scope, disciplines, peer review, open access, licensing, and how papers are published and registered.`,
  alternates: { canonical: "/about" },
};

export default async function AboutPage() {
  const f = await getJournalFacts();
  const blind = f.reviewModel === "double_blind";
  return (
    <ContentPage
      crumbs={[["Home", "/"], ["About", "/about"]]}
      eyebrow="About"
      title={`About ${journal.name}`}
      intro={<p>{journal.description}</p>}
      sections={[
        { id: "aims", label: "Aims & scope" },
        { id: "review", label: "Peer review" },
        { id: "access", label: "Open access & licence" },
        { id: "publishing", label: "How papers are published" },
        { id: "people", label: "Editorial team" },
      ]}
    >
      <h2 id="aims">Aims & scope</h2>
      <p>
        {journal.fullTitle} is an international, peer-reviewed journal for research that speaks beyond a single field. We publish {ARTICLE_TYPES.map((t) => t.label.toLowerCase()).join(", ").replace(/, ([^,]*)$/, " and $1")}
        {f.disciplines.length ? <> in {f.disciplines.length} disciplines: {f.disciplines.map((d, i) => <span key={d.slug}>{i ? (i === f.disciplines.length - 1 ? " and " : ", ") : ""}<Link href={`/archive?discipline=${d.slug}`}>{d.name}</Link></span>)}</> : null}.
      </p>
      <p>Frequency: {journal.frequency}. Papers are published online as soon as they’re ready and collected into volumes and issues. ISSN: {journal.issn}. Publisher: {journal.publisher}.</p>

      <h2 id="review">Peer review</h2>
      <p>
        Every research paper is checked by an editor and then reviewed by independent experts. Review is <strong>{blind ? "double-blind" : "single-blind"}</strong>
        {blind ? ": reviewers don’t know who the authors are, and authors don’t know who reviewed." : ": reviewers see the authors, but authors don’t know who reviewed."} Editors make the final decision — accept, revise or decline — and authors receive the reviewers’ comments anonymously.
      </p>

      <h2 id="access">Open access & licence</h2>
      <p>Every abstract, title and author list is free to read. Registered readers (a free account) can read the full text, view figures, data and video, and download the PDF. Papers are published under {journal.licence}.</p>

      <h2 id="publishing">How papers are published</h2>
      <ul>
        <li>Each paper gets a permanent paper number and web address, and a DOI registered with Crossref.</li>
        <li>Metadata follows Google Scholar’s inclusion guidelines, so papers can be found and cited.</li>
        <li>Corrections are published as new versions; earlier versions stay readable. Withdrawn papers stay on record with a notice.</li>
        <li>Readers can discuss papers; comments are moderated by the editors.</li>
      </ul>
      <p>Read the <Link href="/guidelines">author guidelines</Link> and our <Link href="/about/ethics">ethics &amp; policies</Link>, or <Link href="/archive">browse the archive</Link>.</p>

      <h2 id="people">Editorial team</h2>
      <p>Meet the <Link href="/about/editorial-board">editorial board</Link>, or <Link href="/about/contact">contact the editorial office</Link>.</p>
    </ContentPage>
  );
}
