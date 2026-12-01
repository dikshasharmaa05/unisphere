"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { getViewer, hasAnyRole, ROLE_GROUPS } from "@/lib/auth/session";
import { siteUrl } from "@/lib/env";
import { deliverQueued, sendEmail } from "@/lib/email/send";
import * as T from "@/lib/email/templates";
import { createClient } from "@/lib/supabase/server";
import { campaignRecipients, runAutomation, sendCampaign, type RunSummary } from "./run";
import { automationSchema } from "./settings";
import { setMemberNewsletter, subscribeVisitor, unsubscribe } from "./subscriptions";

type Res = { ok: true; message: string } | { ok: false; error: string };
const freq = z.enum(["immediate", "weekly", "monthly"]);
const isEditor = async () => hasAnyRole(await getViewer(), ROLE_GROUPS.admin);
const isAdmin = async () => hasAnyRole(await getViewer(), ["admin"]);

// ── Public / members ──────────────────────────────────────────────────────
const subscribeSchema = z.object({ email: z.email("Enter a valid email address.").max(320), frequency: freq.default("weekly"), website: z.string().max(0).optional() });

/** Visitor newsletter sign-up (double opt-in). `website` is a honeypot for bots. */
export async function subscribeAction(input: unknown): Promise<Res> {
  const p = subscribeSchema.safeParse(input);
  if (!p.success) {
    if (p.error.issues.some((i) => i.path[0] === "website")) return { ok: true, message: "Check your inbox to confirm." };
    return { ok: false, error: p.error.issues[0]?.message ?? "Enter a valid email address." };
  }
  const r = await subscribeVisitor(p.data.email, p.data.frequency, "website");
  return { ok: true, message: r.already ? "You’re already subscribed." : "Almost done — check your inbox and click the link to confirm." };
}

const memberSchema = z.object({ newsletter: freq.nullable(), reminders: z.boolean(), announcements: z.boolean() });

export async function updateMemberEmailsAction(input: unknown): Promise<{ ok: boolean; message: string }> {
  const viewer = await getViewer();
  if (!viewer?.user.email) return { ok: false, message: "Sign in first." };
  const p = memberSchema.safeParse(input);
  if (!p.success) return { ok: false, message: "Invalid settings." };
  const supabase = await createClient();
  const { error } = await supabase.from("profiles").update({ notify_reminders: p.data.reminders, notify_announcements: p.data.announcements }).eq("id", viewer.user.id);
  if (error) return { ok: false, message: "Couldn’t save your settings." };
  await setMemberNewsletter(viewer.user.id, viewer.user.email, p.data.newsletter);
  revalidatePath("/account");
  return { ok: true, message: "Email settings saved." };
}

export async function unsubscribeAction(kind: string, token: string): Promise<Res> {
  const what = await unsubscribe(kind, token);
  return what ? { ok: true, message: `You’re unsubscribed from ${what}.` } : { ok: false, error: "This link isn’t valid. Manage your emails from your account instead." };
}

// ── Editors ───────────────────────────────────────────────────────────────
export async function saveAutomationAction(input: unknown): Promise<Res> {
  if (!(await isAdmin())) return { ok: false, error: "Only admins can change automation settings." };
  const p = automationSchema.safeParse(input);
  if (!p.success) return { ok: false, error: "Check the values (days must be whole numbers)." };
  const supabase = await createClient();
  const { error } = await supabase.from("site_settings").update({ value: p.data as never }).eq("key", "automation");
  if (error) return { ok: false, error: "Couldn’t save." };
  revalidatePath("/admin/automation");
  return { ok: true, message: "Automation settings saved." };
}

export async function runAutomationNowAction(): Promise<Res & { summary?: RunSummary }> {
  if (!(await isEditor())) return { ok: false, error: "You don’t have permission to do that." };
  const summary = await runAutomation();
  revalidatePath("/admin/automation");
  revalidatePath("/admin/emails");
  const total = summary.reviewerReminders + summary.revisionReminders + summary.draftReminders + summary.editorDigests + summary.newPaperAlerts + summary.digests + summary.campaignEmails;
  return { ok: true, summary, message: total ? `Run complete: ${total} email${total === 1 ? "" : "s"} prepared${summary.delivered ? `, ${summary.delivered} delivered` : ""}.` : "Run complete — nothing was due." };
}

const campaignSchema = z.object({
  id: z.uuid().optional(),
  name: z.string().trim().min(1, "Give the campaign a name.").max(120),
  subject: z.string().trim().max(180),
  preheader: z.string().trim().max(200).optional(),
  body: z.string().max(20000),
  cta_label: z.string().trim().max(60).optional(),
  cta_url: z
    .string()
    .trim()
    .max(500)
    .refine((v) => !v || v.startsWith("https://") || v.startsWith("/"), "Links must start with https:// or /")
    .optional(),
  audience: z.enum(["subscribers", "authors", "reviewers", "members"]),
});

export async function saveCampaignAction(input: unknown): Promise<Res & { id?: string }> {
  if (!(await isEditor())) return { ok: false, error: "You don’t have permission to do that." };
  const p = campaignSchema.safeParse(input);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Check the form." };
  const { id, ...v } = p.data;
  const row = { ...v, preheader: v.preheader || null, cta_label: v.cta_label || null, cta_url: v.cta_url || null };
  const supabase = await createClient();
  if (id) {
    const { error, count } = await supabase.from("campaigns").update(row, { count: "exact" }).eq("id", id).in("status", ["draft", "scheduled"]);
    if (error || !count) return { ok: false, error: "Only drafts and scheduled campaigns can be edited." };
    revalidatePath("/admin/automation");
    return { ok: true, id, message: "Saved." };
  }
  const { data, error } = await supabase.from("campaigns").insert(row).select("id").single();
  if (error || !data) return { ok: false, error: "Couldn’t create the campaign." };
  revalidatePath("/admin/automation");
  return { ok: true, id: data.id, message: "Draft created." };
}

export async function campaignAudienceCountAction(audience: string): Promise<number> {
  if (!(await isEditor())) return 0;
  if (!["subscribers", "authors", "reviewers", "members"].includes(audience)) return 0;
  return new Set((await campaignRecipients(audience)).map((r) => r.email)).size;
}

async function loadCampaign(id: string) {
  const supabase = await createClient();
  const { data } = await supabase.from("campaigns").select("id, subject, preheader, body, cta_label, cta_url, status").eq("id", z.uuid().parse(id)).maybeSingle();
  return data;
}

export async function sendTestCampaignAction(id: string): Promise<Res> {
  const viewer = await getViewer();
  if (!hasAnyRole(viewer, ROLE_GROUPS.admin) || !viewer?.user.email) return { ok: false, error: "You don’t have permission to do that." };
  const c = await loadCampaign(id);
  if (!c) return { ok: false, error: "Campaign not found." };
  if (!c.subject.trim() || !c.body.trim()) return { ok: false, error: "Add a subject and a message first (and save)." };
  const site = siteUrl();
  const cta = c.cta_label && c.cta_url ? { label: c.cta_label, url: c.cta_url.startsWith("/") ? `${site}${c.cta_url}` : c.cta_url } : null;
  await sendEmail({
    to: viewer.user.email,
    toUser: viewer.user.id,
    template: "campaign.test",
    dedupeKey: `campaign-test:${c.id}:${Date.now()}`,
    email: T.campaignEmail({ subject: `[Test] ${c.subject}`, preheader: c.preheader, body: c.body, cta, siteUrl: site, unsubscribe: { url: `${site}/account#notifications`, label: "Unsubscribe link (shown to recipients)" } }),
  });
  return { ok: true, message: `Test sent to ${viewer.user.email} (see Email log).` };
}

export async function sendCampaignNowAction(id: string): Promise<Res> {
  if (!(await isEditor())) return { ok: false, error: "You don’t have permission to do that." };
  const c = await loadCampaign(id);
  if (!c || !["draft", "scheduled"].includes(c.status)) return { ok: false, error: "This campaign was already sent or cancelled." };
  if (!c.subject.trim() || !c.body.trim()) return { ok: false, error: "Add a subject and a message first (and save)." };
  const { recipients } = await sendCampaign(c.id);
  after(() => deliverQueued(5000));
  revalidatePath("/admin/automation");
  return { ok: true, message: recipients ? `Sending to ${recipients} recipient${recipients === 1 ? "" : "s"}.` : "No recipients in this audience — nothing sent." };
}

export async function scheduleCampaignAction(id: string, when: string | null): Promise<Res> {
  if (!(await isEditor())) return { ok: false, error: "You don’t have permission to do that." };
  const c = await loadCampaign(id);
  if (!c || !["draft", "scheduled"].includes(c.status)) return { ok: false, error: "Only drafts can be scheduled." };
  if (when) {
    const at = new Date(when);
    if (Number.isNaN(at.getTime()) || at.getTime() < Date.now() + 60_000) return { ok: false, error: "Pick a time in the future." };
    if (!c.subject.trim() || !c.body.trim()) return { ok: false, error: "Add a subject and a message first (and save)." };
  }
  const supabase = await createClient();
  await supabase.from("campaigns").update(when ? { status: "scheduled", scheduled_at: new Date(when).toISOString() } : { status: "draft", scheduled_at: null }).eq("id", c.id);
  revalidatePath("/admin/automation");
  return { ok: true, message: when ? "Scheduled. It goes out with the next daily run after that time." : "Unscheduled — back to draft." };
}

export async function deleteCampaignAction(id: string): Promise<Res> {
  if (!(await isEditor())) return { ok: false, error: "You don’t have permission to do that." };
  const supabase = await createClient();
  const { count } = await supabase.from("campaigns").delete({ count: "exact" }).eq("id", z.uuid().parse(id)).in("status", ["draft", "scheduled", "cancelled"]);
  revalidatePath("/admin/automation");
  return count ? { ok: true, message: "Deleted." } : { ok: false, error: "Sent campaigns are kept for the record." };
}

/** Admins: add existing contacts — each gets a confirmation email (consent first). */
export async function importSubscribersAction(text: string): Promise<Res> {
  if (!(await isAdmin())) return { ok: false, error: "Only admins can import subscribers." };
  const emails = [...new Set((text.match(/[^\s,;<>"']+@[^\s,;<>"']+\.[^\s,;<>"']+/g) ?? []).map((e) => e.toLowerCase()))].slice(0, 2000);
  if (!emails.length) return { ok: false, error: "No email addresses found." };
  let n = 0;
  for (const e of emails) {
    if (!z.email().safeParse(e).success) continue;
    const r = await subscribeVisitor(e, "weekly", "import");
    if (!r.already) n++;
  }
  revalidatePath("/admin/automation");
  return { ok: true, message: `${n} confirmation email${n === 1 ? "" : "s"} queued. Contacts join the list when they confirm.` };
}
