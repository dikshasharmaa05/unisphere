import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { ChangeRequestType, RequestStatus } from "@/lib/supabase/types";

export type MyChangeRequest = {
  id: string;
  type: ChangeRequestType;
  status: RequestStatus;
  reason: string;
  proposed_changes: string | null;
  created_at: string;
  decided_at: string | null;
  decision_note: string | null;
  article: { slug: string; paper_no: number; title: string } | null;
};

const MINE = "id, type, status, reason, proposed_changes, created_at, decided_at, decision_note, articles(slug, paper_no, version:submission_versions!articles_version_id_fkey(title))";
type Raw = Omit<MyChangeRequest, "article"> & { articles: { slug: string; paper_no: number; version: { title: string } | null } | null };
const shape = (r: Raw): MyChangeRequest => ({
  ...r,
  article: r.articles ? { slug: r.articles.slug, paper_no: r.articles.paper_no, title: r.articles.version?.title ?? "" } : null,
});

/** The signed-in author's own requests (RLS: requester only). */
export async function getMyChangeRequests(): Promise<MyChangeRequest[]> {
  const supabase = await createClient();
  const { data } = await supabase.from("change_requests").select(MINE).order("created_at", { ascending: false }).limit(100);
  return ((data ?? []) as unknown as Raw[]).map(shape);
}

/** The viewer's most recent request for one paper (for the article page card). */
export async function getMyRequestForArticle(articleId: string): Promise<MyChangeRequest | null> {
  const supabase = await createClient();
  const { data } = await supabase.from("change_requests").select(MINE).eq("article_id", articleId).order("created_at", { ascending: false }).limit(1).maybeSingle();
  return data ? shape(data as unknown as Raw) : null;
}

export type ChangeFilter = "pending" | "in_progress" | "completed" | "rejected";
export type ChangeItem = {
  id: string;
  type: ChangeRequestType;
  status: RequestStatus;
  reason: string;
  proposed_changes: string | null;
  created_at: string;
  decided_at: string | null;
  decision_note: string | null;
  decider_name: string | null;
  requester_name: string;
  requester_email: string | null;
  article_id: string;
  article_slug: string;
  article_title: string;
  paper_no: number;
  current_version: number;
  withdrawn: boolean;
  draft_version_id: string | null;
  draft_version: number | null;
  draft_published: boolean | null;
};
export const CHANGE_PAGE = 30;

export async function getChangeQueue(filter: ChangeFilter, page: number): Promise<{ items: ChangeItem[]; total: number }> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("change_request_queue", { p_filter: filter, p_limit: CHANGE_PAGE, p_offset: (page - 1) * CHANGE_PAGE });
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as (ChangeItem & { total_count: number })[];
  return { items: rows, total: Number(rows[0]?.total_count ?? 0) };
}

export async function getChangeCounts(): Promise<{ pending: number; in_progress: number }> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("change_request_counts");
  const r = (data as { pending: number; in_progress: number }[] | null)?.[0];
  return { pending: Number(r?.pending ?? 0), in_progress: Number(r?.in_progress ?? 0) };
}

/** Editors: one request by id (RLS: editors read all). */
export async function getChangeItem(id: string): Promise<ChangeItem | null> {
  const supabase = await createClient();
  const { data: c } = await supabase
    .from("change_requests")
    .select(
      "id, type, status, reason, proposed_changes, created_at, decided_at, decision_note, article_id, resulting_version_id, requester:profiles!change_requests_requester_id_fkey(full_name, email), decider:profiles!change_requests_decided_by_fkey(full_name), articles(slug, paper_no, withdrawn_at, version:submission_versions!articles_version_id_fkey(title, version))",
    )
    .eq("id", id)
    .maybeSingle();
  if (!c) return null;
  const r = c as unknown as {
    requester: { full_name: string | null; email: string | null } | null;
    decider: { full_name: string | null } | null;
    articles: { slug: string; paper_no: number; withdrawn_at: string | null; version: { title: string; version: number } | null } | null;
    resulting_version_id: string | null;
  };
  const draft = r.resulting_version_id ? (await supabase.from("submission_versions").select("version, published_at").eq("id", r.resulting_version_id).maybeSingle()).data : null;
  return {
    id: c.id,
    type: c.type,
    status: c.status,
    reason: c.reason,
    proposed_changes: c.proposed_changes,
    created_at: c.created_at,
    decided_at: c.decided_at,
    decision_note: c.decision_note,
    decider_name: r.decider?.full_name ?? null,
    requester_name: r.requester?.full_name || "Author",
    requester_email: r.requester?.email ?? null,
    article_id: c.article_id,
    article_slug: r.articles?.slug ?? "",
    article_title: r.articles?.version?.title ?? "",
    paper_no: r.articles?.paper_no ?? 0,
    current_version: r.articles?.version?.version ?? 1,
    withdrawn: !!r.articles?.withdrawn_at,
    draft_version_id: r.resulting_version_id,
    draft_version: draft?.version ?? null,
    draft_published: draft ? !!draft.published_at : null,
  };
}

export type CorrectionDraft = { id: string; version: number; title: string; abstract: string; keywords: string[]; html: string; references: string | null };

/** Editors: the open (unpublished) correction version. */
export async function getCorrectionDraft(versionId: string): Promise<CorrectionDraft | null> {
  const supabase = await createClient();
  const [{ data: v }, { data: kw }, { data: body }] = await Promise.all([
    supabase.from("submission_versions").select("id, version, title, abstract, published_at").eq("id", versionId).maybeSingle(),
    supabase.from("version_keywords").select("position, keywords(label)").eq("version_id", versionId).order("position"),
    supabase.from("version_bodies").select("body_html, references_text").eq("version_id", versionId).maybeSingle(),
  ]);
  if (!v || v.published_at) return null;
  return {
    id: v.id,
    version: v.version,
    title: v.title ?? "",
    abstract: v.abstract ?? "",
    keywords: ((kw ?? []) as { keywords: unknown }[]).map((k) => (k.keywords as { label: string } | null)?.label ?? "").filter(Boolean),
    html: body?.body_html ?? "",
    references: body?.references_text ?? null,
  };
}
