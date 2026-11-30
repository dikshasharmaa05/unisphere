/**
 * Single source of truth for journal identity.
 * Values in [square brackets] are deliberate placeholders — replace them with
 * the real, registered values before launch. Never invent real-looking numbers.
 */
export const journal = {
  name: "Unisphere",
  fullTitle: "International Journal of Multidisciplinary Research",
  tagline: "Research that unites the world.",
  description:
    "An open, international journal where researchers from every field share discoveries, read each other’s work and build on it together.",
  issn: "[XXXX-XXXX]",
  doiPrefix: "10.[XXXXX]",
  publisher: "[Publisher name]",
  frequency: "[Quarterly]",
  licence: "[CC BY 4.0]",
  licenceUrl: "[licence URL]",
  editorialEmail: "[editor@journal.org]",
  copyrightYear: "[Year]",
  current: { volume: "[01]", issue: "[01]", label: "[Month Year]" },
  callForPapers: { deadline: "[deadline]" },
  maxManuscriptMb: 20,
  /** Crossref DOI registration (Phase 11). Replace placeholders once the journal is a Crossref member. */
  crossref: {
    depositorName: "[Depositor name]",
    depositorEmail: "[crossref@journal.org]",
    registrant: "[Publisher name]",
    abbrevTitle: "Unisphere",
    /** DOI suffix pattern for "Assign DOIs": {year} = publication year, {paper} = zero-padded paper no. */
    doiSuffix: "unisphere.{year}.{paper}",
  },
} as const;

export type JournalConfig = typeof journal;
