import "server-only";
import { siteUrl } from "@/lib/env";
import { deliverQueued, queueBulk, sendEmail, type Outgoing } from "@/lib/email/send";
import * as T from "@/lib/email/templates";
import { signLink } from "@/lib/email/tokens";
import { createAdminClient } from "@/lib/supabase/server";
import { daysBetween, isoWeek, parseAutomation, reviewerReminderKey, thresholdReached, type AutomationSettings } from "./settings";

/**
 * The daily automation run (Vercel Cron → /api/cron/automation, or "Run now" in the desk).
 * Every email has a dedupe key, so running twice — or catching up after a missed day —
 * never sends anything twice.
 */
const db = () => createAdminClient();
const first = (n: string | null | undefined) => n?.trim().split(/\s+/)[0] || "there";
const short = (list: string | null) => {
  const names = (list ?? "").split(", ").filter(Boolean);
  return names.length > 3 ? `${names.slice(0, 3).join(", ")} et al.` : names.join(", ");
};

export type Unsub = { url: string; label: string; oneClick: string };
export function unsubLinks(kind: "sub" | "user" | "rem", id: string, label: string): Unsub {
  const scope = kind === "sub" ? "unsub-sub" : kind === "user" ? "unsub-user" : "unsub-reminders";
  const t = encodeURIComponent(signLink(scope, id));
  const site = siteUrl();
  return { url: `${site}/unsubscribe?k=${kind}&t=${t}`, label, oneClick: `${site}/api/unsubscribe?k=${kind}&t=${t}` };
}
const bulkOf = (u: Unsub) => ({ unsubscribeUrl: u.url, oneClickUrl: u.oneClick });

export async function getAutomation(): Promise<AutomationSettings> {
  const { data } = await db().from("site_settings").select("value").eq("key", "automation").maybeSingle();
  return parseAutomation(data?.value);
}

// ── Reminders ──────────────────────────────────────────────────────────────
async function reviewerReminders(s: AutomationSettings, now: Date) {
  if (!s.reviewer_reminders) return 0;
  const { data: reviews } = await db().from("reviews").select("id, reviewer_id, due_at, version_id").eq("status", "assigned").not("due_at", "is", null);
  let n = 0;
  for (const r of reviews ?? []) {
    const key = reviewerReminderKey(new Date(r.due_at!), now, s);
    if (!key) continue;
    const [{ data: p }, { data: v }] = await Promise.all([
      db().from("profiles").select("id, email, full_name").eq("id", r.reviewer_id).maybeSingle(),
      db().from("submission_versions").select("title").eq("id", r.version_id).maybeSingle(),
    ]);
    if (!p?.email) continue;
    const site = siteUrl();
    await sendEmail({
      to: p.email,
      toUser: p.id,
      template: "reminder.review",
      dedupeKey: `remind-review:${r.id}:${key}`,
      email: T.reviewerReminder({ name: first(p.full_name), title: v?.title || "Untitled manuscript", due: r.due_at!, overdue: key !== "before", url: `${site}/review/${r.id}`, siteUrl: site }),
    });
    n++;
  }
  return n;
}

async function authorReminders(s: AutomationSettings, now: Date) {
  let revisions = 0;
  let drafts = 0;
  const site = siteUrl();
  if (s.revision_reminders && s.revision_days.length) {
    const { data } = await db().from("submissions").select("id, ref, submitter_id, decided_at, current_version_id").eq("status", "revision_requested").not("decided_at", "is", null);
    for (const sub of data ?? []) {
      const t = thresholdReached(daysBetween(new Date(sub.decided_at!), now), s.revision_days);
      if (!t) continue;
      const [{ data: p }, { data: v }] = await Promise.all([
        db().from("profiles").select("id, email, full_name").eq("id", sub.submitter_id).maybeSingle(),
        db().from("submission_versions").select("title").eq("id", sub.current_version_id ?? "").maybeSingle(),
      ]);
      if (!p?.email) continue;
      const u = unsubLinks("rem", p.id, "Stop reminder emails");
      await sendEmail({
        to: p.email,
        toUser: p.id,
        template: "reminder.revision",
        preference: "notify_reminders",
        dedupeKey: `remind-revision:${sub.id}:${sub.decided_at}:${t}`,
        email: T.revisionReminder({ name: first(p.full_name), title: v?.title || "Untitled", ref: sub.ref, days: t, url: `${site}/dashboard/submissions/${sub.id}`, siteUrl: site, unsubscribe: u }),
      });
      revisions++;
    }
  }
  if (s.draft_reminders && s.draft_days.length) {
    const { data } = await db().from("submissions").select("id, submitter_id, updated_at, current_version_id").eq("status", "draft");
    for (const sub of data ?? []) {
      const t = thresholdReached(daysBetween(new Date(sub.updated_at), now), s.draft_days);
      if (!t) continue;
      const [{ data: p }, { data: v }] = await Promise.all([
        db().from("profiles").select("id, email, full_name").eq("id", sub.submitter_id).maybeSingle(),
        db().from("submission_versions").select("title").eq("id", sub.current_version_id ?? "").maybeSingle(),
      ]);
      if (!p?.email) continue;
      const u = unsubLinks("rem", p.id, "Stop reminder emails");
      await sendEmail({
        to: p.email,
        toUser: p.id,
        template: "reminder.draft",
        preference: "notify_reminders",
        dedupeKey: `remind-draft:${sub.id}:${t}`,
        email: T.draftReminder({ name: first(p.full_name), title: v?.title?.trim() || "Untitled draft", days: t, url: `${site}/submit/${sub.id}`, siteUrl: site, unsubscribe: u }),
      });
      drafts++;
    }
  }
  return { revisions, drafts };
}

async function editorDigests(s: AutomationSettings, now: Date) {
  if (!s.editor_digest || now.getUTCDay() !== s.editor_digest_weekday) return 0;
  const c = async (q: PromiseLike<{ count: number | null }>) => (await q).count ?? 0;
  const [newSubs, inReview, overdue, accepted, comments, changes] = await Promise.all([
    c(db().from("submissions").select("id", { count: "exact", head: true }).in("status", ["submitted", "editorial_check"])),
    c(db().from("submissions").select("id", { count: "exact", head: true }).eq("status", "in_review")),
    c(db().from("reviews").select("id", { count: "exact", head: true }).eq("status", "assigned").lt("due_at", now.toISOString())),
    c(db().from("submissions").select("id", { count: "exact", head: true }).eq("status", "accepted")),
    c(db().from("comments").select("id", { count: "exact", head: true }).eq("status", "pending")),
    c(db().from("change_requests").select("id", { count: "exact", head: true }).in("status", ["pending", "approved"])),
  ]);
  const items: [string, number, string][] = [
    ["New submissions to check", newSubs, "/admin"],
    ["In peer review", inReview, "/admin"],
    ["Overdue reviews", overdue, "/admin"],
    ["Accepted, awaiting publication", accepted, "/admin"],
    ["Comments waiting", comments, "/admin/comments"],
    ["Change requests open", changes, "/admin/change-requests"],
  ];
  if (!items.some(([, n]) => n)) return 0;
  const { data: roles } = await db().from("user_roles").select("user_id").in("role", ["editor", "admin"]);
  const ids = [...new Set((roles ?? []).map((r) => r.user_id))];
  if (!ids.length) return 0;
  const { data: people } = await db().from("profiles").select("id, email, full_name").in("id", ids);
  const site = siteUrl();
  let n = 0;
  for (const p of people ?? []) {
    if (!p.email) continue;
    await sendEmail({
      to: p.email,
      toUser: p.id,
      template: "editor.digest",
      preference: "notify_editorial",
      dedupeKey: `editor-digest:${isoWeek(now)}:${p.id}`,
      email: T.editorDigest({ name: first(p.full_name), items, siteUrl: site, unsubscribe: { url: `${site}/account#notifications`, label: "Change your notification settings" } }),
    });
    n++;
  }
  return n;
}

// ── Newsletter ─────────────────────────────────────────────────────────────
async function papersSince(since: Date): Promise<(T.PaperItem & { id: string })[]> {
  const { data } = await db().rpc("search_articles", { p_sort: "newest", p_limit: 100 });
  const site = siteUrl();
  return (data ?? [])
    .filter((r) => !r.withdrawn && new Date(r.published_at) >= since)
    .map((r) => ({ id: r.article_id, title: r.title, url: `${site}/articles/${r.slug}`, authors: short(r.authors), discipline: r.discipline_name, abstract: r.abstract }));
}

type Sub = { id: string; email: string; user_id: string | null };
async function activeSubscribers(frequency: "immediate" | "weekly" | "monthly"): Promise<Sub[]> {
  const { data } = await db().from("newsletter_subscribers").select("id, email, user_id").eq("status", "active").eq("frequency", frequency).limit(50000);
  return data ?? [];
}

/** New-paper alerts for "immediate" subscribers (also called right after publishing). */
export async function newPaperAlerts(now = new Date(), onlyArticleId?: string) {
  const s = await getAutomation();
  if (!s.newsletter) return 0;
  const papers = (await papersSince(new Date(now.getTime() - 3 * 86_400_000))).filter((p) => !onlyArticleId || p.id === onlyArticleId);
  if (!papers.length) return 0;
  const subs = await activeSubscribers("immediate");
  const site = siteUrl();
  const items = papers.flatMap((paper) =>
    subs.map((sub) => {
      const u = unsubLinks("sub", sub.id, "Unsubscribe from new-paper emails");
      return { to: sub.email, toUser: sub.user_id, template: "newsletter.paper", dedupeKey: `nl-paper:${paper.id}:${sub.id}`, bulk: bulkOf(u), email: T.newPaper({ paper, siteUrl: site, unsubscribe: u }) };
    }),
  );
  return queueBulk(items);
}

async function digests(s: AutomationSettings, now: Date) {
  if (!s.newsletter) return 0;
  let n = 0;
  const site = siteUrl();
  for (const period of ["weekly", "monthly"] as const) {
    const due = period === "weekly" ? now.getUTCDay() === s.weekly_digest_weekday : now.getUTCDate() === s.monthly_digest_day;
    if (!due) continue;
    const since = new Date(now.getTime() - (period === "weekly" ? 7 : 31) * 86_400_000);
    const papers = await papersSince(since);
    const subs = await activeSubscribers(period);
    if (!papers.length || !subs.length) continue;
    const stamp = now.toISOString().slice(0, 10);
    n += await queueBulk(
      subs.map((sub) => {
        const u = unsubLinks("sub", sub.id, "Unsubscribe from the newsletter");
        return { to: sub.email, toUser: sub.user_id, template: `newsletter.${period}`, dedupeKey: `nl-${period}:${stamp}:${sub.id}`, bulk: bulkOf(u), email: T.digest({ period, papers, siteUrl: site, unsubscribe: u }) };
      }),
    );
    await db().from("newsletter_subscribers").update({ last_digest_at: now.toISOString() }).in("id", subs.map((x) => x.id));
  }
  return n;
}

// ── Campaigns ──────────────────────────────────────────────────────────────
export type Recipient = { email: string; user_id: string | null; unsub: Unsub };

/** Who a campaign goes to — consent respected (active subscribers / members who didn't opt out). */
export async function campaignRecipients(audience: string): Promise<Recipient[]> {
  if (audience === "subscribers") {
    const { data } = await db().from("newsletter_subscribers").select("id, email, user_id").eq("status", "active").limit(50000);
    return (data ?? []).map((s) => ({ email: s.email, user_id: s.user_id, unsub: unsubLinks("sub", s.id, "Unsubscribe from the newsletter") }));
  }
  let ids: string[] | null = null;
  if (audience === "authors" || audience === "reviewers") {
    const { data } = await db().from("user_roles").select("user_id").eq("role", audience === "authors" ? "author" : "reviewer");
    ids = [...new Set((data ?? []).map((r) => r.user_id))];
    if (!ids.length) return [];
  }
  let q = db().from("profiles").select("id, email").eq("notify_announcements", true).not("email", "is", null).limit(50000);
  if (ids) q = q.in("id", ids);
  const { data } = await q;
  return (data ?? []).map((p) => ({ email: p.email!, user_id: p.id, unsub: unsubLinks("user", p.id, "Stop announcement emails") }));
}

/** Render + queue a campaign for its audience, then mark it sent. */
export async function sendCampaign(id: string): Promise<{ recipients: number }> {
  const { data: c } = await db().from("campaigns").select("id, subject, preheader, body, cta_label, cta_url, audience, status").eq("id", id).maybeSingle();
  if (!c || c.status === "sent" || c.status === "cancelled") return { recipients: 0 };
  await db().from("campaigns").update({ status: "sending" }).eq("id", id);
  const site = siteUrl();
  const cta = c.cta_label && c.cta_url ? { label: c.cta_label, url: c.cta_url.startsWith("/") ? `${site}${c.cta_url}` : c.cta_url } : null;
  const seen = new Set<string>();
  const people = (await campaignRecipients(c.audience)).filter((r) => (seen.has(r.email) ? false : (seen.add(r.email), true)));
  await queueBulk(
    people.map((r) => ({
      to: r.email,
      toUser: r.user_id,
      template: "campaign",
      dedupeKey: `campaign:${c.id}:${r.email}`,
      bulk: bulkOf(r.unsub),
      email: T.campaignEmail({ subject: c.subject, preheader: c.preheader, body: c.body, cta, siteUrl: site, unsubscribe: r.unsub }),
    })),
  );
  await db().from("campaigns").update({ status: "sent", sent_at: new Date().toISOString(), recipients: people.length }).eq("id", id);
  return { recipients: people.length };
}

async function scheduledCampaigns(now: Date) {
  const { data } = await db().from("campaigns").select("id").eq("status", "scheduled").lte("scheduled_at", now.toISOString());
  let n = 0;
  for (const c of data ?? []) n += (await sendCampaign(c.id)).recipients;
  return n;
}

// ── Welcome ───────────────────────────────────────────────────────────────
export async function sendWelcome(userId: string) {
  try {
    const s = await getAutomation();
    if (!s.welcome) return;
    const { data: p } = await db().from("profiles").select("id, email, full_name, created_at").eq("id", userId).maybeSingle();
    // Only for new accounts (a returning user signing in again doesn't get it).
    if (!p?.email || daysBetween(new Date(p.created_at), new Date()) > 7) return;
    await sendEmail({ to: p.email, toUser: p.id, template: "welcome", dedupeKey: `welcome:${p.id}`, email: T.welcome({ name: first(p.full_name), siteUrl: siteUrl() }) } satisfies Outgoing);
  } catch (e) {
    console.error("[email] welcome failed", e instanceof Error ? e.message : e);
  }
}

// ── The run ───────────────────────────────────────────────────────────────
export type RunSummary = { at: string; reviewerReminders: number; revisionReminders: number; draftReminders: number; editorDigests: number; newPaperAlerts: number; digests: number; campaignEmails: number; delivered: number; failed: number };

export async function runAutomation(now = new Date()): Promise<RunSummary> {
  const s = await getAutomation();
  const reviewer = await reviewerReminders(s, now);
  const { revisions, drafts } = await authorReminders(s, now);
  const editors = await editorDigests(s, now);
  const alerts = await newPaperAlerts(now);
  const dig = await digests(s, now);
  const camp = await scheduledCampaigns(now);
  const { sent, failed } = await deliverQueued(5000);
  const summary: RunSummary = { at: now.toISOString(), reviewerReminders: reviewer, revisionReminders: revisions, draftReminders: drafts, editorDigests: editors, newPaperAlerts: alerts, digests: dig, campaignEmails: camp, delivered: sent, failed };
  await db().from("site_settings").update({ value: summary as never }).eq("key", "automation_last_run");
  return summary;
}
