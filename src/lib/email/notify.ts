import "server-only";
import { siteUrl } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/server";
import { sendEmail } from "./send";
import * as T from "./templates";

/**
 * Event notifications. Each looks up recipients with the service role (emails aren't
 * readable through RLS), renders a template and hands it to sendEmail. Call them via
 * next/server `after()` so they never delay or break the user's action.
 */
const db = () => createAdminClient();
const first = (name: string | null | undefined) => (name?.trim().split(/\s+/)[0] || "there");
const dateLong = (d: string) => new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const REC: Record<string, string> = { accept: "Accept", minor_revision: "Minor revision", major_revision: "Major revision", reject: "Reject" };

async function profile(id: string | null | undefined) {
  if (!id) return null;
  const { data } = await db().from("profiles").select("id, email, full_name").eq("id", id).maybeSingle();
  return data?.email ? data : null;
}

/** Editors and admins (deduplicated), minus anyone excluded. */
async function editors(exclude: (string | null | undefined)[] = []) {
  const { data: roles } = await db().from("user_roles").select("user_id").in("role", ["editor", "admin"]);
  const ids = [...new Set((roles ?? []).map((r) => r.user_id))].filter((id) => !exclude.includes(id));
  if (!ids.length) return [];
  const { data } = await db().from("profiles").select("id, email, full_name").in("id", ids);
  return (data ?? []).filter((p) => p.email);
}

const safely =
  <A extends unknown[]>(name: string, fn: (...a: A) => Promise<void>) =>
  async (...a: A) => {
    try {
      await fn(...a);
    } catch (e) {
      console.error(`[email] ${name} failed`, e instanceof Error ? e.message : e);
    }
  };

// ── Submissions ────────────────────────────────────────────────────────────
export const notifySubmissionReceived = safely("submission", async (submissionId: string) => {
  const { data: s } = await db().from("submissions").select("id, ref, submitter_id, current_version_id, disciplines(name)").eq("id", submissionId).maybeSingle();
  if (!s?.current_version_id) return;
  const { data: v } = await db().from("submission_versions").select("id, title, version, submitted_at").eq("id", s.current_version_id).maybeSingle();
  if (!v?.submitted_at) return;
  const site = siteUrl();
  const author = await profile(s.submitter_id);
  if (author)
    await sendEmail({
      to: author.email!,
      toUser: author.id,
      template: "submission.received",
      dedupeKey: `submitted:${v.id}`,
      email: T.submissionReceived({ name: first(author.full_name), title: v.title || "Untitled", ref: s.ref, version: v.version, url: `${site}/dashboard/submissions/${s.id}`, siteUrl: site }),
    });
  const discipline = (s.disciplines as unknown as { name: string } | null)?.name ?? null;
  for (const e of await editors([s.submitter_id]))
    await sendEmail({
      to: e.email!,
      toUser: e.id,
      template: "editor.new_submission",
      preference: "notify_editorial",
      dedupeKey: `editor-new:${v.id}:${e.id}`,
      email: T.editorNewSubmission({ title: v.title || "Untitled", ref: s.ref, version: v.version, discipline, url: `${site}/admin?id=${s.id}`, siteUrl: site }),
    });
});

export const notifyReviewerAssigned = safely("reviewer", async (submissionId: string, reviewerId: string) => {
  const { data: r } = await db()
    .from("reviews")
    .select("id, due_at, version_id, status")
    .eq("submission_id", submissionId)
    .eq("reviewer_id", reviewerId)
    .order("assigned_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!r || r.status !== "assigned") return;
  const [{ data: v }, reviewer, { data: setting }] = await Promise.all([
    db().from("submission_versions").select("title").eq("id", r.version_id).maybeSingle(),
    profile(reviewerId),
    db().from("site_settings").select("value").eq("key", "review_model").maybeSingle(),
  ]);
  if (!reviewer) return;
  const site = siteUrl();
  await sendEmail({
    to: reviewer.email!,
    toUser: reviewer.id,
    template: "review.assigned",
    dedupeKey: `review-assigned:${r.id}`,
    email: T.reviewerAssigned({ name: first(reviewer.full_name), title: v?.title || "Untitled manuscript", due: r.due_at ? dateLong(r.due_at) : null, url: `${site}/review/${r.id}`, doubleBlind: setting?.value !== "single_blind", siteUrl: site }),
  });
});

export const notifyReviewSubmitted = safely("review-submitted", async (reviewId: string) => {
  const { data: r } = await db().from("reviews").select("id, submission_id, reviewer_id, recommendation, version_id, status").eq("id", reviewId).maybeSingle();
  if (!r || r.status !== "submitted") return;
  const [{ data: s }, { data: v }] = await Promise.all([
    db().from("submissions").select("ref").eq("id", r.submission_id).maybeSingle(),
    db().from("submission_versions").select("title").eq("id", r.version_id).maybeSingle(),
  ]);
  const site = siteUrl();
  for (const e of await editors([r.reviewer_id]))
    await sendEmail({
      to: e.email!,
      toUser: e.id,
      template: "editor.review_submitted",
      preference: "notify_editorial",
      dedupeKey: `review-submitted:${r.id}:${e.id}`,
      email: T.editorReviewSubmitted({ title: v?.title || "Untitled", ref: s?.ref ?? "", recommendation: REC[r.recommendation ?? ""] ?? "—", url: `${site}/admin?id=${r.submission_id}`, siteUrl: site }),
    });
});

export const notifyDecision = safely("decision", async (submissionId: string) => {
  const { data: d } = await db().from("editorial_decisions").select("id, decision, note_to_author, version_id").eq("submission_id", submissionId).order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (!d) return;
  const [{ data: s }, { data: v }, { count }] = await Promise.all([
    db().from("submissions").select("id, ref, submitter_id").eq("id", submissionId).maybeSingle(),
    db().from("submission_versions").select("title").eq("id", d.version_id ?? "").maybeSingle(),
    db().from("reviews").select("id", { count: "exact", head: true }).eq("submission_id", submissionId).eq("version_id", d.version_id ?? "").eq("status", "submitted"),
  ]);
  const author = await profile(s?.submitter_id);
  if (!s || !author) return;
  const site = siteUrl();
  await sendEmail({
    to: author.email!,
    toUser: author.id,
    template: `decision.${d.decision}`,
    dedupeKey: `decision:${d.id}`,
    email: T.decisionMade({ name: first(author.full_name), title: v?.title || "Untitled", ref: s.ref, decision: d.decision, note: d.note_to_author, hasReviews: (count ?? 0) > 0, url: `${site}/dashboard/submissions/${s.id}`, siteUrl: site }),
  });
});

export const notifyPublished = safely("published", async (articleId: string) => {
  const { data: a } = await db().from("articles").select("id, slug, paper_no, doi, submission_id, version_id").eq("id", articleId).maybeSingle();
  if (!a) return;
  const [{ data: s }, { data: v }] = await Promise.all([
    db().from("submissions").select("submitter_id").eq("id", a.submission_id).maybeSingle(),
    db().from("submission_versions").select("title").eq("id", a.version_id).maybeSingle(),
  ]);
  const author = await profile(s?.submitter_id);
  if (!author) return;
  const site = siteUrl();
  await sendEmail({
    to: author.email!,
    toUser: author.id,
    template: "article.published",
    dedupeKey: `published:${a.id}`,
    email: T.articlePublished({ name: first(author.full_name), title: v?.title || "Untitled", paperNo: a.paper_no, doi: a.doi, url: `${site}/articles/${a.slug}`, siteUrl: site }),
  });
});

// ── Discussion ─────────────────────────────────────────────────────────────
export const notifyCommentModerated = safely("comment", async (commentId: string, moderatorId: string) => {
  const { data: c } = await db().from("comments").select("id, author_id, body, status, moderation_note, parent_id, article_id").eq("id", commentId).maybeSingle();
  if (!c || c.status === "pending") return;
  const { data: a } = await db().from("articles").select("slug, version_id").eq("id", c.article_id).maybeSingle();
  const { data: v } = await db().from("submission_versions").select("title").eq("id", a?.version_id ?? "").maybeSingle();
  if (!a) return;
  const site = siteUrl();
  const url = `${site}/articles/${a.slug}#discussion`;
  const title = v?.title || "a paper";
  const author = c.author_id !== moderatorId ? await profile(c.author_id) : null;
  if (author)
    await sendEmail({
      to: author.email!,
      toUser: author.id,
      template: `comment.${c.status}`,
      preference: "notify_comments",
      dedupeKey: `comment:${c.id}:${c.status}`,
      email: T.commentModerated({ name: first(author.full_name), title, approved: c.status === "approved", excerpt: c.body, note: c.moderation_note, url, siteUrl: site }),
    });
  if (c.status === "approved" && c.parent_id) {
    const { data: parent } = await db().from("comments").select("author_id, status").eq("id", c.parent_id).maybeSingle();
    if (parent && parent.status === "approved" && parent.author_id !== c.author_id) {
      const [to, replier] = await Promise.all([profile(parent.author_id), profile(c.author_id)]);
      if (to)
        await sendEmail({
          to: to.email!,
          toUser: to.id,
          template: "comment.reply",
          preference: "notify_comments",
          dedupeKey: `reply:${c.id}`,
          email: T.commentReply({ name: first(to.full_name), replier: replier?.full_name || "Someone", title, excerpt: c.body, url, siteUrl: site }),
        });
    }
  }
});

// ── Change requests ────────────────────────────────────────────────────────
export const notifyChangeRequestCreated = safely("change-request", async (requestId: string) => {
  const { data: c } = await db().from("change_requests").select("id, type, reason, requester_id, article_id").eq("id", requestId).maybeSingle();
  if (!c) return;
  const { data: a } = await db().from("articles").select("paper_no, version_id").eq("id", c.article_id).maybeSingle();
  const { data: v } = await db().from("submission_versions").select("title").eq("id", a?.version_id ?? "").maybeSingle();
  const site = siteUrl();
  for (const e of await editors([c.requester_id]))
    await sendEmail({
      to: e.email!,
      toUser: e.id,
      template: "editor.change_request",
      preference: "notify_editorial",
      dedupeKey: `cr-new:${c.id}:${e.id}`,
      email: T.editorChangeRequest({ title: v?.title || "Untitled", paperNo: a?.paper_no ?? 0, type: c.type, reason: c.reason, url: `${site}/admin/change-requests`, siteUrl: site }),
    });
});

export const notifyChangeRequestDecided = safely("change-request-decided", async (requestId: string, outcome: "approved" | "declined" | "withdrawn" | "corrected") => {
  const { data: c } = await db().from("change_requests").select("id, type, requester_id, article_id, decision_note").eq("id", requestId).maybeSingle();
  if (!c) return;
  const [{ data: a }, to] = await Promise.all([db().from("articles").select("slug, version_id").eq("id", c.article_id).maybeSingle(), profile(c.requester_id)]);
  if (!a || !to) return;
  const { data: v } = await db().from("submission_versions").select("title").eq("id", a.version_id).maybeSingle();
  const site = siteUrl();
  await sendEmail({
    to: to.email!,
    toUser: to.id,
    template: `change_request.${outcome}`,
    dedupeKey: `cr:${c.id}:${outcome}`,
    email: T.changeRequestDecided({ name: first(to.full_name), title: v?.title || "your paper", type: c.type, outcome, note: c.decision_note, url: `${site}/articles/${a.slug}`, siteUrl: site }),
  });
});
