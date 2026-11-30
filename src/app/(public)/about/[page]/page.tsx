import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { OrcidBadge } from "@/components/auth/OrcidBadge";
import { ContentPage } from "@/components/layout/ContentPage";
import { journal } from "@/config/journal";
import { getEditorialBoard } from "@/lib/authors/queries";

type Props = { params: Promise<{ page: string }> };
const PAGES = {
  "editorial-board": { title: "Editorial board", description: `The editors and board members of ${journal.fullTitle} (${journal.name}), with their affiliations and research interests.` },
  contact: { title: "Contact", description: `How to reach the ${journal.name} editorial office about submissions, peer review, published papers and corrections.` },
  ethics: { title: "Ethics & policies", description: `${journal.name} publication ethics: authorship, originality and plagiarism, conflicts of interest, research ethics, data, AI use, peer review and corrections.` },
} as const;
type Slug = keyof typeof PAGES;
const isSlug = (s: string): s is Slug => s in PAGES;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { page } = await params;
  if (!isSlug(page)) return { title: "Not found", robots: { index: false } };
  const meta = PAGES[page];
  // The board page stays out of search until it has members (an empty page helps nobody).
  const empty = page === "editorial-board" && (await getEditorialBoard()).length === 0;
  return { title: meta.title, description: meta.description, alternates: { canonical: `/about/${page}` }, robots: empty ? { index: false, follow: true } : undefined };
}

export default async function AboutSubPage({ params }: Props) {
  const { page } = await params;
  if (!isSlug(page)) notFound();
  const crumbs: [string, string][] = [["Home", "/"], ["About", "/about"], [PAGES[page].title, `/about/${page}`]];

  if (page === "editorial-board") {
    const board = await getEditorialBoard();
    return (
      <ContentPage crumbs={crumbs} eyebrow="About" title="Editorial board" intro={<p>The editors who oversee peer review and publication at {journal.name}.</p>}>
        {board.length === 0 ? (
          <p className="note">The editorial board will be announced here soon.</p>
        ) : (
          <ul className="!list-none !pl-0">
            {board.map((m) => (
              <li key={m.handle} className="!mt-4 rounded-[22px] bg-bg p-5 font-sans">
                <p className="text-xs font-bold uppercase tracking-wide text-teal-deep">{m.board_title}</p>
                <h2 className="!mt-1 !text-lg">
                  <Link href={`/authors/${m.handle}`} className="!font-extrabold !text-ink !no-underline hover:!underline">{m.full_name}</Link>
                </h2>
                {m.affiliation && <p className="!mt-0.5 text-sm text-muted">{m.affiliation}</p>}
                {m.orcid && <OrcidBadge orcid={m.orcid} className="mt-1.5" />}
                {m.bio && <p className="!mt-2 font-serif text-[15px] leading-relaxed text-ink-soft">{m.bio}</p>}
              </li>
            ))}
          </ul>
        )}
      </ContentPage>
    );
  }

  if (page === "contact") {
    return (
      <ContentPage crumbs={crumbs} eyebrow="About" title="Contact the editorial office" intro={<p>We read every message. The quickest route depends on what you need.</p>}>
        <h2>General & editorial enquiries</h2>
        <p>Email <a href={`mailto:${journal.editorialEmail}`}>{journal.editorialEmail}</a>. We usually reply within [n] working days.</p>
        <h2>Your submission</h2>
        <p>Follow its status on your <Link href="/dashboard">dashboard</Link>. Decisions and reviewer comments appear there and by email. Please include your submission reference when you write.</p>
        <h2>A published paper</h2>
        <p>Authors can ask for a correction or withdrawal with <em>Request a change</em> on the paper’s page. Readers can join the moderated discussion under each paper, or report a concern by email.</p>
        <h2>Reviewing for us</h2>
        <p>If you’d like to review, email us with your field, affiliation and ORCID iD.</p>
        <h2>Postal address</h2>
        <p>{journal.publisher}, [street address], [city, postcode], [country].</p>
      </ContentPage>
    );
  }

  return (
    <ContentPage
      crumbs={crumbs}
      eyebrow="About"
      title="Ethics & policies"
      intro={<p>The standards authors, reviewers and editors at {journal.name} work to, based on established guidance for scholarly publishing such as the Committee on Publication Ethics (COPE) core practices.</p>}
      sections={[
        { id: "authorship", label: "Authorship" },
        { id: "originality", label: "Originality & plagiarism" },
        { id: "conflicts", label: "Conflicts of interest" },
        { id: "research", label: "Research ethics & consent" },
        { id: "data", label: "Data availability" },
        { id: "ai", label: "Use of AI tools" },
        { id: "review", label: "Peer review" },
        { id: "corrections", label: "Corrections & retractions" },
        { id: "discussion", label: "Discussion & comments" },
      ]}
    >
      <h2 id="authorship">Authorship</h2>
      <p>Everyone listed as an author must have made a substantial contribution to the work, helped write or revise it, approved the final version and accept responsibility for it. Others who helped belong in the acknowledgements. Changes to the author list after submission need the agreement of all authors.</p>
      <h2 id="originality">Originality & plagiarism</h2>
      <p>Submissions must be original, not published or under consideration elsewhere. Text, data or images from other sources — including the authors’ own earlier work — must be cited. Manuscripts may be checked for overlap with published literature; plagiarism, fabrication or image manipulation leads to rejection or, after publication, retraction.</p>
      <h2 id="conflicts">Conflicts of interest</h2>
      <p>Authors declare funding and any financial or personal relationships that could be seen to influence the work. Reviewers and editors decline manuscripts where they have a conflict — the system never assigns authors to review their own work.</p>
      <h2 id="research">Research ethics & consent</h2>
      <p>Research involving people or animals must have approval from an appropriate ethics committee, and participants must have given informed consent, stated in the manuscript. Identifying details of participants are published only with their written consent.</p>
      <h2 id="data">Data availability</h2>
      <p>Authors are encouraged to share the data behind their results, by uploading datasets with the paper or linking to a repository, and to include a data availability statement.</p>
      <h2 id="ai">Use of AI tools</h2>
      <p>Generative AI tools can’t be authors, because they can’t take responsibility for the work. Authors who use them — for example for language editing or code — say how in the manuscript and remain responsible for accuracy. Reviewers must not upload manuscripts they review to AI tools.</p>
      <h2 id="review">Peer review</h2>
      <p>Manuscripts under review are confidential. Reviewers judge the work on its merits, give constructive comments and disclose conflicts. The identities of reviewers are never shared with authors.</p>
      <h2 id="corrections">Corrections & retractions</h2>
      <p>Errors in published papers are corrected transparently: corrections appear as a new version marked “Corrected”, with the earlier version kept in the version history. Papers with serious problems are withdrawn and stay on record with a notice explaining why. Authors request changes from the paper’s page; editors may also act on concerns raised by readers.</p>
      <h2 id="discussion">Discussion & comments</h2>
      <p>Reader comments are moderated before they appear and must be respectful and on topic. Editors remove spam, personal attacks and off-topic content; readers can report comments.</p>
      <p>Concerns about a paper? Write to <a href={`mailto:${journal.editorialEmail}`}>{journal.editorialEmail}</a>. See also our <Link href="/privacy">privacy policy</Link> and <Link href="/terms">terms</Link>.</p>
    </ContentPage>
  );
}
