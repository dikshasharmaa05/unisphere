"use server";

import { after } from "next/server";
import { notifyChangeRequestCreated, notifyChangeRequestDecided } from "@/lib/email/notify";
import { revalidatePath, updateTag } from "next/cache";
import { z } from "zod";
import { getViewer, hasAnyRole, ROLE_GROUPS } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";

type Res = { ok: true; message: string } | { ok: false; error: string };
const fail = (e: { code?: string; message?: string } | null, fallback: string): Res => ({
  ok: false,
  error: e?.code === "P0001" && e.message ? e.message : e?.code === "42501" || e?.code === "42P17" ? "You don’t have permission to do that." : fallback,
});
const uuid = z.uuid();

async function slugOf(articleId: string) {
  const supabase = await createClient();
  const { data } = await supabase.from("articles").select("slug").eq("id", articleId).maybeSingle();
  return data?.slug ?? null;
}
function refreshArticle(slug: string | null) {
  updateTag("home");
  if (slug) revalidatePath(`/articles/${slug}`);
  revalidatePath("/admin", "layout");
  revalidatePath("/dashboard");
}
async function requireEditor() {
  const viewer = await getViewer();
  return hasAnyRole(viewer, ROLE_GROUPS.admin);
}

// ── Authors ────────────────────────────────────────────────────────────────
const requestSchema = z
  .object({
    articleId: uuid,
    type: z.enum(["correction", "withdrawal"]),
    reason: z.string().trim().min(10, "Explain the reason in at least 10 characters.").max(5000),
    proposed: z.string().trim().max(20000).optional(),
  })
  .refine((d) => d.type === "withdrawal" || (d.proposed ?? "").length >= 10, { message: "Describe the correction you’d like made (what to change, and where).", path: ["proposed"] });

export async function requestChangeAction(input: unknown): Promise<Res> {
  const viewer = await getViewer();
  if (!viewer) return { ok: false, error: "Sign in first." };
  const p = requestSchema.safeParse(input);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Check the form." };
  const supabase = await createClient();
  const { data: created, error } = await supabase
    .from("change_requests")
    .insert({
      article_id: p.data.articleId,
      type: p.data.type,
      reason: p.data.reason,
      proposed_changes: p.data.type === "correction" ? p.data.proposed : null,
    })
    .select("id")
    .single();
  if (created) after(() => notifyChangeRequestCreated(created.id));
  if (error) return fail(error, "Only the paper’s authors can request changes. Signed in with the account you submitted from?");
  refreshArticle(await slugOf(p.data.articleId));
  return { ok: true, message: "Request sent. The editors will review it — you’ll see their reply here and on your dashboard." };
}

export async function cancelChangeRequestAction(requestId: string): Promise<Res> {
  const viewer = await getViewer();
  if (!viewer) return { ok: false, error: "Sign in first." };
  const supabase = await createClient();
  const { data: row } = await supabase.from("change_requests").select("article_id").eq("id", uuid.parse(requestId)).maybeSingle();
  const { error, count } = await supabase.from("change_requests").delete({ count: "exact" }).eq("id", requestId);
  if (error || !count) return { ok: false, error: "This request can no longer be cancelled — the editors have already replied." };
  refreshArticle(row ? await slugOf(row.article_id) : null);
  return { ok: true, message: "Request cancelled." };
}

// ── Editors ────────────────────────────────────────────────────────────────
const decideSchema = z.object({ requestId: uuid, approve: z.boolean(), note: z.string().trim().max(5000).optional() });

/** Approve / reject. Approving a correction also opens its draft; approving a withdrawal withdraws the paper. */
export async function decideChangeRequestAction(input: unknown): Promise<Res & { draft?: string | null }> {
  if (!(await requireEditor())) return { ok: false, error: "You don’t have permission to do that." };
  const p = decideSchema.safeParse(input);
  if (!p.success) return { ok: false, error: "The note is too long." };
  const supabase = await createClient();
  const { data: cr } = await supabase.from("change_requests").select("type, article_id").eq("id", p.data.requestId).maybeSingle();
  if (!cr) return { ok: false, error: "Request not found." };
  const { error } = await supabase.rpc("decide_change_request", { p_request: p.data.requestId, p_approve: p.data.approve, p_note: p.data.note || undefined });
  if (error) return fail(error, "Couldn’t save the decision.");
  const outcome = !p.data.approve ? "declined" : cr.type === "withdrawal" ? "withdrawn" : "approved";
  const reqId = p.data.requestId;
  after(() => notifyChangeRequestDecided(reqId, outcome));
  let draft: string | null = null;
  if (p.data.approve && cr.type === "correction") {
    const { data } = await supabase.rpc("start_correction", { p_request: p.data.requestId });
    draft = (data as string | null) ?? null;
  }
  refreshArticle(await slugOf(cr.article_id));
  if (p.data.approve && cr.type === "withdrawal") {
    revalidatePath("/", "layout");
  }
  return {
    ok: true,
    draft,
    message: !p.data.approve ? "Request declined. The author sees your note." : cr.type === "withdrawal" ? "Paper withdrawn. It stays on record with your notice." : "Approved — edit the correction, then publish it.",
  };
}

const metaSchema = z.object({
  versionId: uuid,
  title: z.string().trim().min(5, "Add a title.").max(500),
  abstract: z.string().trim().min(50, "The abstract needs at least 50 characters.").max(5000),
  keywords: z.array(z.string().trim().min(1).max(80)).max(10, "Up to 10 keywords."),
});

export async function saveCorrectionMetaAction(input: unknown): Promise<Res> {
  if (!(await requireEditor())) return { ok: false, error: "You don’t have permission to do that." };
  const p = metaSchema.safeParse(input);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Check the form." };
  const supabase = await createClient();
  const { error, count } = await supabase
    .from("submission_versions")
    .update({ title: p.data.title, abstract: p.data.abstract }, { count: "exact" })
    .eq("id", p.data.versionId)
    .is("published_at", null);
  if (error || !count) return fail(error, "Couldn’t save — is this correction still open?");
  const { error: kwErr } = await supabase.rpc("set_version_keywords", { p_version: p.data.versionId, p_labels: p.data.keywords });
  if (kwErr) return fail(kwErr, "Saved the title and abstract, but not the keywords.");
  revalidatePath("/admin", "layout");
  return { ok: true, message: "Correction details saved (not public yet)." };
}

export async function publishCorrectionAction(requestId: string): Promise<Res> {
  if (!(await requireEditor())) return { ok: false, error: "You don’t have permission to do that." };
  const supabase = await createClient();
  const { data: cr } = await supabase.from("change_requests").select("article_id").eq("id", uuid.parse(requestId)).maybeSingle();
  const { data: oldPdf, error } = await supabase.rpc("publish_correction", { p_request: requestId });
  if (error) return fail(error, "Couldn’t publish the correction.");
  after(() => notifyChangeRequestDecided(requestId, "corrected"));
  if (oldPdf) await supabase.storage.from("final-pdfs").remove([oldPdf as string]);
  refreshArticle(cr ? await slugOf(cr.article_id) : null);
  revalidatePath("/", "layout");
  return {
    ok: true,
    message: oldPdf
      ? "Correction published. The old typeset PDF was removed — readers get a regenerated PDF until you upload a new one."
      : "Correction published. The previous version stays in the version history.",
  };
}

export async function discardCorrectionAction(input: unknown): Promise<Res> {
  if (!(await requireEditor())) return { ok: false, error: "You don’t have permission to do that." };
  const p = z.object({ requestId: uuid, note: z.string().trim().max(5000).optional() }).safeParse(input);
  if (!p.success) return { ok: false, error: "The note is too long." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("discard_correction", { p_request: p.data.requestId, p_note: p.data.note || undefined });
  if (error) return fail(error, "Couldn’t discard the correction.");
  const discarded = p.data.requestId;
  after(() => notifyChangeRequestDecided(discarded, "declined"));
  revalidatePath("/admin", "layout");
  revalidatePath("/dashboard");
  return { ok: true, message: "Correction discarded. The public version is unchanged." };
}
