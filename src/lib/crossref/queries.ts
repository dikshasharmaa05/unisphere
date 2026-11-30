import "server-only";
import { siteUrl } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";
import type { DepositArticle } from "./deposit";

export type CrossrefRow = {
  id: string;
  slug: string;
  paper_no: number;
  title: string;
  doi: string | null;
  published_at: string;
  doi_deposited_at: string | null;
  withdrawn: boolean;
  issue: { volume: number; number: number } | null;
};

/** Editors: every published article with its DOI / deposit status. */
export async function getCrossrefRows(): Promise<CrossrefRow[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("articles")
    .select("id, slug, paper_no, doi, published_at, doi_deposited_at, withdrawn_at, version:submission_versions!articles_version_id_fkey(title), issue:issues(number, published_at, volumes(number))")
    .order("paper_no", { ascending: false })
    .limit(1000);
  return ((data ?? []) as unknown as {
    id: string; slug: string; paper_no: number; doi: string | null; published_at: string; doi_deposited_at: string | null; withdrawn_at: string | null;
    version: { title: string } | null; issue: { number: number; published_at: string | null; volumes: { number: number } | null } | null;
  }[]).map((a) => ({
    id: a.id,
    slug: a.slug,
    paper_no: a.paper_no,
    title: a.version?.title ?? "",
    doi: a.doi,
    published_at: a.published_at,
    doi_deposited_at: a.doi_deposited_at,
    withdrawn: !!a.withdrawn_at,
    issue: a.issue?.published_at && a.issue.volumes ? { volume: a.issue.volumes.number, number: a.issue.number } : null,
  }));
}

/** Full deposit metadata for the chosen articles (only those with a DOI). */
export async function getDepositArticles(ids: string[]): Promise<DepositArticle[]> {
  if (!ids.length) return [];
  const supabase = await createClient();
  const { data } = await supabase
    .from("articles")
    .select("id, slug, paper_no, doi, published_at, first_page, last_page, licence, version_id, version:submission_versions!articles_version_id_fkey(title, abstract), issue:issues(number, published_at, volumes(number))")
    .in("id", ids)
    .not("doi", "is", null);
  const site = siteUrl();
  const rows = (data ?? []) as unknown as {
    id: string; slug: string; paper_no: number; doi: string; published_at: string; first_page: number | null; last_page: number | null; licence: string | null; version_id: string;
    version: { title: string; abstract: string } | null; issue: { number: number; published_at: string | null; volumes: { number: number } | null } | null;
  }[];
  return Promise.all(
    rows.map(async (a) => {
      const { data: authors } = await supabase.rpc("published_authors", { p_version: a.version_id });
      return {
        id: a.id,
        doi: a.doi,
        url: `${site}/articles/${a.slug}`,
        title: a.version?.title ?? "",
        abstract: a.version?.abstract ?? "",
        published_at: a.published_at,
        paper_no: a.paper_no,
        first_page: a.first_page,
        last_page: a.last_page,
        licence: a.licence,
        authors: (authors ?? []).map((x) => ({ full_name: x.full_name, affiliation: x.affiliation, affiliation_ror: x.affiliation_ror, orcid: x.orcid })),
        issue: a.issue?.published_at && a.issue.volumes ? { volume: a.issue.volumes.number, number: a.issue.number, published_at: a.issue.published_at } : null,
      };
    }),
  );
}

export async function getRecentBatches() {
  const supabase = await createClient();
  const { data } = await supabase.from("crossref_batches").select("id, batch_id, created_at, article_ids, deposited_at, creator:profiles!crossref_batches_created_by_fkey(full_name)").order("created_at", { ascending: false }).limit(10);
  return ((data ?? []) as unknown as { id: string; batch_id: string; created_at: string; article_ids: string[]; deposited_at: string | null; creator: { full_name: string } | null }[]);
}
