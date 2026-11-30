import type { Metadata } from "next";
import Link from "next/link";
import { ContentPage } from "@/components/layout/ContentPage";
import { journal } from "@/config/journal";
import { getJournalFacts } from "@/lib/journal/facts";
import { ARTICLE_TYPES } from "@/lib/submissions/labels";

export const metadata: Metadata = {
  title: "Author guidelines",
  description: `How to prepare and submit a manuscript to ${journal.name}: article types, formatting, files, anonymising for peer review, declarations, revisions and publication.`,
  alternates: { canonical: "/guidelines" },
};

const SECTIONS = [
  { id: "scope", label: "Scope & article types" },
  { id: "prepare", label: "Preparing your manuscript" },
  { id: "files", label: "Files you can upload" },
  { id: "anonymise", label: "Anonymising for review" },
  { id: "authors", label: "Authors & ORCID" },
  { id: "declarations", label: "Declarations" },
  { id: "process", label: "After you submit" },
  { id: "publication", label: "Publication" },
  { id: "changes", label: "Corrections & withdrawals" },
];

const typeHelp: Record<string, string> = {
  original_research: "New findings from your own study — methods, results and discussion.",
  review_article: "A critical synthesis of published work on a defined question.",
  case_study: "An in-depth account of a single case, site, programme or event and what it shows.",
  short_communication: "A concise report of an important preliminary or focused result.",
};

export default async function GuidelinesPage() {
  const f = await getJournalFacts();
  const blind = f.reviewModel === "double_blind";
  const mb = (k: string) => f.limits[k]?.maxMb ?? 0;
  return (
    <ContentPage
      crumbs={[["Home", "/"], ["Author guidelines", "/guidelines"]]}
      eyebrow="For authors"
      title="Author guidelines"
      intro={<p>Everything you need to prepare a manuscript for {journal.name}, from formatting and files to what happens after you submit.</p>}
      sections={SECTIONS}
      aside={
        <div className="rounded-[28px] bg-lime p-5 text-[13px] leading-relaxed">
          <p className="font-extrabold">Ready to submit?</p>
          <p className="mt-1">Create a free account, then follow the four-step form. You can save and come back at any time.</p>
          <Link href="/submit" className="mt-3 inline-flex min-h-11 items-center rounded-full bg-ink px-5 text-sm font-bold text-white">Submit an article</Link>
        </div>
      }
    >
      <h2 id="scope">Scope & article types</h2>
      <p>
        {journal.name} publishes peer-reviewed research across disciplines{f.disciplines.length ? <>: {f.disciplines.map((d, i) => <span key={d.slug}>{i ? ", " : ""}<Link href={`/archive?discipline=${d.slug}`}>{d.name}</Link></span>)}</> : null}. We accept:
      </p>
      <ul>
        {ARTICLE_TYPES.map((t) => (
          <li key={t.value}><strong>{t.label}.</strong> {typeHelp[t.value]}</li>
        ))}
      </ul>

      <h2 id="prepare">Preparing your manuscript</h2>
      <ul>
        <li><strong>Title</strong> — specific and informative (at least 5 characters; most good titles are 8–20 words).</li>
        <li><strong>Abstract</strong> — a single paragraph of roughly 150–300 words stating the question, approach, main results and conclusion. The abstract is public, so it must stand on its own.</li>
        <li><strong>Keywords</strong> — up to 10 terms readers would search for.</li>
        <li><strong>Structure</strong> — for research articles, use Introduction, Methods, Results, Discussion and Conclusion, with numbered headings if helpful. Reviews and case studies may use headings that suit the content.</li>
        <li><strong>Figures and tables</strong> — number them in the order they are cited and give each a caption that explains it without the main text.</li>
        <li><strong>References</strong> — list every source cited, in a consistent style, with DOIs where available.</li>
        <li><strong>Language</strong> — manuscripts are published in English. Clear, plain writing is reviewed faster.</li>
      </ul>
      <p className="note">Template: [download link for the journal’s manuscript template].</p>

      <h2 id="files">Files you can upload</h2>
      <table>
        <thead><tr><th>File</th><th>Formats</th><th>Max size</th></tr></thead>
        <tbody>
          <tr><td>Manuscript (required)</td><td>DOCX or PDF</td><td>{mb("manuscript")} MB</td></tr>
          <tr><td>Figures</td><td>PNG, JPG, SVG</td><td>{mb("figure")} MB each</td></tr>
          <tr><td>Images</td><td>PNG, JPG</td><td>{mb("image")} MB each</td></tr>
          <tr><td>Datasets</td><td>CSV, XLSX</td><td>{mb("dataset")} MB each</td></tr>
          <tr><td>Video</td><td>MP4, WebM — or a YouTube / Vimeo link (preferred)</td><td>{mb("video_upload")} MB</td></tr>
          <tr><td>Supplementary material / title page</td><td>PDF</td><td>{mb("supplementary")} MB</td></tr>
        </tbody>
      </table>
      <p>Up to {f.limits.maxImagesAndFiguresPerVersion ?? 20} images and figures per version. DOCX manuscripts let our editors typeset the full text directly from your file.</p>

      <h2 id="anonymise">Anonymising for review</h2>
      {blind ? (
        <>
          <p>Peer review at {journal.name} is <strong>double-blind</strong>: reviewers don’t see who the authors are, and authors don’t see who reviewed. To keep it that way:</p>
          <ul>
            <li>Remove names, affiliations, acknowledgements and funding details from the manuscript file.</li>
            <li>Cite your own earlier work in the third person (“Smith et al. showed…”, not “we showed…”).</li>
            <li>Remove author names from document properties.</li>
            <li>Upload a separate title page (as a supplementary PDF) and mark it as <em>contains author identities</em> — reviewers never see files marked this way.</li>
          </ul>
        </>
      ) : (
        <p>Peer review at {journal.name} is <strong>single-blind</strong>: reviewers can see the authors, but authors don’t see who reviewed. You don’t need to anonymise your manuscript.</p>
      )}

      <h2 id="authors">Authors & ORCID</h2>
      <p>List everyone who made a substantial contribution to the work and approved the final version, in the order they should appear. Mark one corresponding author; their email is used for correspondence but is never shown publicly. Add each author’s institution (the form suggests official names from the Research Organization Registry) and, if they have one, their <a href="https://orcid.org" rel="noopener">ORCID iD</a> — it appears on the published paper and in its Crossref record.</p>

      <h2 id="declarations">Declarations</h2>
      <p>When you submit, you confirm that the work is original, isn’t under consideration elsewhere, and that all authors agree to its submission. In the manuscript, include where relevant:</p>
      <ul>
        <li>Ethics approval and informed consent for research involving people or animals.</li>
        <li>Conflicts of interest and funding sources (in the title page while review is double-blind).</li>
        <li>A data availability statement.</li>
        <li>Any use of generative AI tools and what they were used for. AI tools can’t be listed as authors.</li>
      </ul>
      <p>See our <Link href="/about/ethics">ethics &amp; policies</Link> for details.</p>

      <h2 id="process">After you submit</h2>
      <ol>
        <li><strong>Editorial check</strong> — an editor confirms the manuscript is in scope and complete.</li>
        <li><strong>Peer review</strong> — usually two or more independent reviewers. Typical time to first decision: [n] weeks.</li>
        <li><strong>Decision</strong> — accept, revise or decline, with the editors’ note and the reviewers’ comments.</li>
        <li><strong>Revision</strong> — if revisions are requested, you upload a new version from your dashboard; every version is kept.</li>
      </ol>
      <p>You can follow every step on your dashboard, and we email you at each decision.</p>

      <h2 id="publication">Publication</h2>
      <p>Accepted papers are typeset and published online with a permanent paper number and web address, then assigned to a volume and issue. Each paper receives a DOI registered with Crossref. Abstracts are open to everyone; the full text, figures, data and PDF are available to registered readers. Licence: {journal.licence}. Publication fee: [fee details, if any].</p>

      <h2 id="changes">Corrections & withdrawals</h2>
      <p>Published papers are never edited silently. If you find an error, use <em>Request a change</em> on your paper’s page. Approved corrections are published as a new version marked “Corrected”, and earlier versions stay readable in the version history. Withdrawn papers remain on record with a notice.</p>
      <p>Questions? Contact the editorial office at <a href={`mailto:${journal.editorialEmail}`}>{journal.editorialEmail}</a>.</p>
    </ContentPage>
  );
}
