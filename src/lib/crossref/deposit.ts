/**
 * Crossref deposit XML (schema 5.3.1) for journal articles — pure, unit-tested.
 * Upload the file at https://doi.crossref.org (Admin tool / web deposit) after
 * replacing the placeholders in src/config/journal.ts.
 */
import { journal } from "@/config/journal";
import { splitName } from "@/lib/citations";

export type DepositAuthor = { full_name: string; affiliation: string | null; affiliation_ror: string | null; orcid: string | null };
export type DepositArticle = {
  id: string;
  doi: string;
  url: string;
  title: string;
  abstract: string;
  published_at: string;
  paper_no: number;
  first_page: number | null;
  last_page: number | null;
  licence: string | null;
  authors: DepositAuthor[];
  issue: { volume: number; number: number; published_at: string | null } | null;
};

export const isPlaceholder = (v: string | null | undefined) => !v || /^\[.*\]$/.test(v.trim()) || v.includes("[");
const x = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
// Strip characters XML 1.0 forbids (control chars other than tab/newline/CR).
const clean = (s: string) => s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, "");
const t = (s: string) => x(clean(s));

/** CC licence label → canonical URL (Crossref wants a licence URL). */
export function licenceUrl(label: string | null): string | null {
  if (!label) return null;
  const m = label.match(/CC\s*(BY(?:[-\s](?:NC|SA|ND))*|0)\s*([0-9.]+)?/i);
  if (!m) return /^https?:\/\//.test(label) ? label : null;
  if (m[1]!.toUpperCase() === "0") return "https://creativecommons.org/publicdomain/zero/1.0/";
  const kind = m[1]!.toLowerCase().replace(/\s+/g, "-");
  return `https://creativecommons.org/licenses/${kind}/${m[2] ?? "4.0"}/`;
}

/** Crossref date parts (UTC). */
function date(tag: string, iso: string, indent: string) {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${indent}<${tag} media_type="online">\n${indent}  <month>${p(d.getUTCMonth() + 1)}</month>\n${indent}  <day>${p(d.getUTCDate())}</day>\n${indent}  <year>${d.getUTCFullYear()}</year>\n${indent}</${tag}>`;
}

function person(a: DepositAuthor, i: number) {
  const { given, family } = splitName(a.full_name);
  const lines = [`          <person_name sequence="${i === 0 ? "first" : "additional"}" contributor_role="author">`];
  if (given) lines.push(`            <given_name>${t(given)}</given_name>`);
  lines.push(`            <surname>${t(family || a.full_name)}</surname>`);
  if (a.affiliation) {
    lines.push("            <affiliations>", "              <institution>", `                <institution_name>${t(a.affiliation)}</institution_name>`);
    if (a.affiliation_ror && /^https:\/\/ror\.org\/0[a-z0-9]{8}$/.test(a.affiliation_ror)) lines.push(`                <institution_id type="ror">${t(a.affiliation_ror)}</institution_id>`);
    lines.push("              </institution>", "            </affiliations>");
  }
  if (a.orcid && /^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/.test(a.orcid)) lines.push(`            <ORCID authenticated="false">https://orcid.org/${a.orcid}</ORCID>`);
  lines.push("          </person_name>");
  return lines.join("\n");
}

function article(a: DepositArticle) {
  const lic = licenceUrl(a.licence) ?? (isPlaceholder(journal.licenceUrl) ? null : journal.licenceUrl);
  const paras = a.abstract.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  return [
    `      <journal_article publication_type="full_text" language="en">`,
    `        <titles>`,
    `          <title>${t(a.title)}</title>`,
    `        </titles>`,
    ...(a.authors.length ? [`        <contributors>`, ...a.authors.map(person), `        </contributors>`] : []),
    ...(paras.length ? [`        <jats:abstract>`, ...paras.map((p) => `          <jats:p>${t(p)}</jats:p>`), `        </jats:abstract>`] : []),
    date("publication_date", a.published_at, "        "),
    ...(a.first_page ? [`        <pages>`, `          <first_page>${a.first_page}</first_page>`, ...(a.last_page ? [`          <last_page>${a.last_page}</last_page>`] : []), `        </pages>`] : []),
    `        <publisher_item>`,
    `          <item_number item_number_type="article_number">${a.paper_no}</item_number>`,
    `        </publisher_item>`,
    ...(lic ? [`        <ai:program name="AccessIndicators">`, `          <ai:license_ref applies_to="vor">${t(lic)}</ai:license_ref>`, `        </ai:program>`] : []),
    `        <doi_data>`,
    `          <doi>${t(a.doi)}</doi>`,
    `          <resource>${t(a.url)}</resource>`,
    `        </doi_data>`,
    `      </journal_article>`,
  ].join("\n");
}

function journalBlock(issue: DepositArticle["issue"], items: DepositArticle[]) {
  const issn = isPlaceholder(journal.issn) ? null : journal.issn;
  return [
    `    <journal>`,
    `      <journal_metadata language="en">`,
    `        <full_title>${t(journal.fullTitle)}</full_title>`,
    `        <abbrev_title>${t(journal.crossref.abbrevTitle)}</abbrev_title>`,
    ...(issn ? [`        <issn media_type="electronic">${t(issn)}</issn>`] : []),
    `      </journal_metadata>`,
    ...(issue
      ? [
          `      <journal_issue>`,
          date("publication_date", issue.published_at ?? items[0]!.published_at, "        "),
          `        <journal_volume>`,
          `          <volume>${issue.volume}</volume>`,
          `        </journal_volume>`,
          `        <issue>${issue.number}</issue>`,
          `      </journal_issue>`,
        ]
      : []),
    ...items.map(article),
    `    </journal>`,
  ].join("\n");
}

/** Crossref timestamps must increase with every deposit of the same DOI: yyyyMMddHHmmssSSS. */
export const crossrefTimestamp = (d = new Date()) => d.toISOString().replace(/[-:TZ.]/g, "").slice(0, 17);

export function buildDeposit(articles: DepositArticle[], opts: { batchId: string; now?: Date }): string {
  if (!articles.length) throw new Error("No articles to deposit.");
  // One <journal> per issue (Crossref groups articles under their issue); online-first papers without an issue go last.
  const groups = new Map<string, { issue: DepositArticle["issue"]; items: DepositArticle[] }>();
  for (const a of articles) {
    const key = a.issue ? `${a.issue.volume}-${a.issue.number}` : "none";
    if (!groups.has(key)) groups.set(key, { issue: a.issue, items: [] });
    groups.get(key)!.items.push(a);
  }
  const ordered = [...groups.entries()].sort(([a], [b]) => (a === "none" ? 1 : b === "none" ? -1 : a.localeCompare(b, undefined, { numeric: true })));
  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<doi_batch xmlns="http://www.crossref.org/schema/5.3.1" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:jats="http://www.ncbi.nlm.nih.gov/JATS1" xmlns:ai="http://www.crossref.org/AccessIndicators.xsd" version="5.3.1" xsi:schemaLocation="http://www.crossref.org/schema/5.3.1 https://www.crossref.org/schemas/crossref5.3.1.xsd">`,
    `  <head>`,
    `    <doi_batch_id>${t(opts.batchId)}</doi_batch_id>`,
    `    <timestamp>${crossrefTimestamp(opts.now)}</timestamp>`,
    `    <depositor>`,
    `      <depositor_name>${t(journal.crossref.depositorName)}</depositor_name>`,
    `      <email_address>${t(journal.crossref.depositorEmail)}</email_address>`,
    `    </depositor>`,
    `    <registrant>${t(journal.crossref.registrant)}</registrant>`,
    `  </head>`,
    `  <body>`,
    ...ordered.map(([, g]) => journalBlock(g.issue, g.items)),
    `  </body>`,
    `</doi_batch>`,
    "",
  ].join("\n");
}

/** What must be fixed before a real deposit (config placeholders + per-article problems). */
export function depositWarnings(articles: Pick<DepositArticle, "id" | "doi" | "title">[]): string[] {
  const w: string[] = [];
  if (isPlaceholder(journal.doiPrefix)) w.push("DOI prefix is still a placeholder (journal.doiPrefix).");
  if (isPlaceholder(journal.issn)) w.push("ISSN is a placeholder — Crossref needs the journal’s ISSN.");
  if (isPlaceholder(journal.crossref.depositorName) || isPlaceholder(journal.crossref.depositorEmail)) w.push("Depositor name/email are placeholders (journal.crossref).");
  if (isPlaceholder(journal.crossref.registrant)) w.push("Registrant (publisher) is a placeholder.");
  for (const a of articles) {
    if (!isPlaceholder(journal.doiPrefix) && !a.doi.startsWith(`${journal.doiPrefix}/`)) w.push(`“${a.title}”: DOI ${a.doi} doesn’t use the journal’s prefix ${journal.doiPrefix}.`);
  }
  return w;
}

/** DOI from the configured pattern, or null while the prefix is a placeholder. */
export function suggestDoi(paperNo: number, publishedAt: string): string | null {
  if (isPlaceholder(journal.doiPrefix)) return null;
  const suffix = journal.crossref.doiSuffix.replace("{year}", String(new Date(publishedAt).getUTCFullYear())).replace("{paper}", String(paperNo).padStart(5, "0"));
  return `${journal.doiPrefix}/${suffix}`;
}
