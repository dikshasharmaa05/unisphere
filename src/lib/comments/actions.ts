"use server";

import { after } from "next/server";
import { notifyCommentModerated } from "@/lib/email/notify";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getViewer, hasAnyRole, ROLE_GROUPS } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";

type Res = { ok: true; message: string; approved?: boolean } | { ok: false; error: string };

const fail = (e: { code?: string; message?: string } | null, fallback: string): Res => ({
  ok: false,
  error: e?.code === "P0001" && e.message ? e.message : e?.code === "23505" ? "You’ve already reported this comment." : fallback,
});

const postSchema = z.object({
  articleId: z.uuid(),
  slug: z.string().regex(/^[a-z0-9-]{1,200}$/),
  parentId: z.uuid().nullable().optional(),
  body: z
    .string()
    .transform((s) => s.replace(/\r\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim())
    .pipe(z.string().min(2, "Write a little more.").max(5000, "Keep comments under 5,000 characters.")),
});

/** Post a comment or reply. Readers' comments wait for an editor; editors' own comments publish straight away. */
export async function postCommentAction(input: unknown): Promise<Res> {
  const viewer = await getViewer();
  if (!viewer) return { ok: false, error: "Sign in to join the discussion." };
  const p = postSchema.safeParse(input);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Check your comment." };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("comments")
    .insert({ article_id: p.data.articleId, parent_id: p.data.parentId ?? null, body: p.data.body })
    .select("id")
    .single();
  if (error || !data) return fail(error, "Couldn’t post your comment. Discussion may be closed for this paper.");
  let approved = false;
  if (hasAnyRole(viewer, ROLE_GROUPS.admin)) {
    const { error: modErr } = await supabase.rpc("moderate_comment", { p_comment: data.id, p_approve: true, p_note: undefined });
    approved = !modErr;
  }
  revalidatePath(`/articles/${p.data.slug}`);
  revalidatePath("/admin", "layout");
  return { ok: true, approved, message: approved ? "Posted." : "Thanks! Your comment will appear once an editor approves it." };
}

export async function deleteCommentAction(commentId: string, slug: string): Promise<Res> {
  const viewer = await getViewer();
  if (!viewer) return { ok: false, error: "Sign in first." };
  const id = z.uuid().parse(commentId);
  const supabase = await createClient();
  // RLS: authors may delete only their own *pending* comments; editors any.
  const { error, count } = await supabase.from("comments").delete({ count: "exact" }).eq("id", id);
  if (error || !count) return { ok: false, error: "This comment can no longer be deleted." };
  revalidatePath(`/articles/${z.string().parse(slug)}`);
  revalidatePath("/admin", "layout");
  return { ok: true, message: "Comment deleted." };
}

const reportSchema = z.object({ commentId: z.uuid(), slug: z.string(), reason: z.string().trim().max(500).optional() });

export async function reportCommentAction(input: unknown): Promise<Res> {
  const viewer = await getViewer();
  if (!viewer) return { ok: false, error: "Sign in to report a comment." };
  const p = reportSchema.safeParse(input);
  if (!p.success) return { ok: false, error: "Keep the reason under 500 characters." };
  const supabase = await createClient();
  const { error } = await supabase.from("comment_reports").insert({ comment_id: p.data.commentId, reason: p.data.reason || null });
  if (error) return fail(error, "Couldn’t send the report.");
  revalidatePath("/admin", "layout");
  return { ok: true, message: "Thanks — an editor will take a look." };
}

const modSchema = z.object({ commentId: z.uuid(), approve: z.boolean(), note: z.string().trim().max(1000).optional() });

/** Editors: approve / reject (or remove a published comment). */
export async function moderateCommentAction(input: unknown): Promise<Res> {
  const viewer = await getViewer();
  if (!hasAnyRole(viewer, ROLE_GROUPS.admin)) return { ok: false, error: "You don’t have permission to do that." };
  const p = modSchema.safeParse(input);
  if (!p.success) return { ok: false, error: "Keep the note under 1,000 characters." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("moderate_comment", { p_comment: p.data.commentId, p_approve: p.data.approve, p_note: p.data.note || undefined });
  if (error) return fail(error, "Couldn’t update the comment.");
  const commentId = p.data.commentId;
  const moderator = viewer!.user.id;
  after(() => notifyCommentModerated(commentId, moderator));
  const { data: c } = await supabase.from("comments").select("articles(slug)").eq("id", p.data.commentId).maybeSingle();
  const slug = (c?.articles as unknown as { slug: string } | null)?.slug;
  if (slug) revalidatePath(`/articles/${slug}`);
  revalidatePath("/admin", "layout");
  return { ok: true, message: p.data.approve ? "Approved — it’s now public." : "Rejected — hidden from readers." };
}
