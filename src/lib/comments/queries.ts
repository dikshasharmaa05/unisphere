import "server-only";
import { createClient } from "@/lib/supabase/server";

export type CommentRole = "author" | "editor" | "reader";
export type ArticleComment = {
  id: string;
  parent_id: string | null;
  body: string;
  status: "pending" | "approved" | "rejected";
  created_at: string;
  author_name: string;
  author_affiliation: string | null;
  author_role: CommentRole;
  is_mine: boolean;
  moderation_note: string | null;
  reported_by_me: boolean;
};
export type CommentThread = ArticleComment & { replies: ArticleComment[] };

/**
 * Discussion for an article: approved comments for everyone, plus the viewer's own
 * pending/rejected ones. Replies whose parent isn't visible are dropped (unless the viewer's own).
 */
export async function getDiscussion(articleId: string): Promise<CommentThread[]> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("get_article_comments", { p_article: articleId });
  const rows = (data ?? []) as ArticleComment[];
  const threads = new Map<string, CommentThread>();
  for (const c of rows) if (!c.parent_id) threads.set(c.id, { ...c, replies: [] });
  for (const c of rows) {
    if (!c.parent_id) continue;
    const parent = threads.get(c.parent_id);
    if (parent) parent.replies.push(c);
  }
  return [...threads.values()];
}

export type QueueFilter = "pending" | "reported" | "approved" | "rejected";
export type QueueItem = {
  id: string;
  body: string;
  status: ArticleComment["status"];
  created_at: string;
  parent_id: string | null;
  parent_body: string | null;
  moderated_at: string | null;
  moderation_note: string | null;
  moderator_name: string | null;
  author_name: string;
  author_email: string | null;
  author_affiliation: string | null;
  article_slug: string;
  article_title: string;
  paper_no: number;
  report_count: number;
  report_reasons: string[];
};
export const QUEUE_PAGE = 30;

export async function getModerationQueue(filter: QueueFilter, page: number): Promise<{ items: QueueItem[]; total: number }> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("moderation_queue", { p_filter: filter, p_limit: QUEUE_PAGE, p_offset: (page - 1) * QUEUE_PAGE });
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as (QueueItem & { total_count: number })[];
  return { items: rows, total: Number(rows[0]?.total_count ?? 0) };
}

export async function getModerationCounts(): Promise<{ pending: number; reported: number }> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("moderation_counts");
  const r = (data as { pending: number; reported: number }[] | null)?.[0];
  return { pending: Number(r?.pending ?? 0), reported: Number(r?.reported ?? 0) };
}
