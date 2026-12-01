import type { Metadata } from "next";
import { AutomationSettingsForm, CampaignList, ImportSubscribers, NewCampaignButton, RunNowButton, type CampaignRow } from "@/components/admin/AutomationPanel";
import { AdminHeader } from "@/components/admin/Feedback";
import { requireRole, ROLE_GROUPS } from "@/lib/auth/session";
import { parseAutomation } from "@/lib/automation/settings";
import { isEmailConfigured } from "@/lib/email/send";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Automation" };
const when = (d: string) => new Date(d).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

export default async function Page() {
  const viewer = await requireRole(ROLE_GROUPS.admin, "/admin/automation");
  const supabase = await createClient();
  const [{ data: settings }, { data: campaigns }, active, pending, unsub] = await Promise.all([
    supabase.from("site_settings").select("key, value").in("key", ["automation", "automation_last_run"]),
    supabase.from("campaigns").select("id, name, subject, audience, status, scheduled_at, sent_at, recipients").order("created_at", { ascending: false }).limit(50),
    supabase.from("newsletter_subscribers").select("id", { count: "exact", head: true }).eq("status", "active"),
    supabase.from("newsletter_subscribers").select("id", { count: "exact", head: true }).eq("status", "pending"),
    supabase.from("newsletter_subscribers").select("id", { count: "exact", head: true }).eq("status", "unsubscribed"),
  ]);
  const s = parseAutomation(settings?.find((x) => x.key === "automation")?.value);
  const last = settings?.find((x) => x.key === "automation_last_run")?.value as { at?: string; delivered?: number; reviewerReminders?: number; revisionReminders?: number; draftReminders?: number; editorDigests?: number; newPaperAlerts?: number; digests?: number; campaignEmails?: number } | null;
  const isAdmin = viewer.roles.includes("admin");
  return (
    <div className="flex flex-col gap-5">
      <AdminHeader title="Automation" />
      <p className="max-w-3xl text-sm leading-relaxed text-muted">
        Reminders, digests, newsletter and campaigns run automatically once a day (Vercel Cron → <span className="font-mono text-xs">/api/cron/automation</span>). Nothing is ever sent twice. Every bulk email carries a one-click unsubscribe link.
        {!isEmailConfigured() && " Email sending isn’t set up yet, so emails are recorded in the Email log instead of delivered."}
      </p>
      <section aria-labelledby="run" className="flex flex-wrap items-start justify-between gap-4 rounded-[24px] bg-surface p-5">
        <div>
          <h2 id="run" className="text-sm font-extrabold">Last run</h2>
          {last?.at ? (
            <p className="mt-1 text-sm text-ink-soft">
              {when(last.at)} · reminders {(last.reviewerReminders ?? 0) + (last.revisionReminders ?? 0) + (last.draftReminders ?? 0)} · editor digests {last.editorDigests ?? 0} · new-paper alerts {last.newPaperAlerts ?? 0} · digests {last.digests ?? 0} · campaign emails {last.campaignEmails ?? 0} · delivered {last.delivered ?? 0}
            </p>
          ) : (
            <p className="mt-1 text-sm text-muted">Hasn’t run yet. It runs daily once deployed with <span className="font-mono text-xs">CRON_SECRET</span> set.</p>
          )}
        </div>
        <RunNowButton />
      </section>
      <section aria-labelledby="settings" className="rounded-[24px] bg-surface p-5">
        <h2 id="settings" className="mb-3 text-lg font-extrabold">Settings</h2>
        <AutomationSettingsForm initial={s} canEdit={isAdmin} />
      </section>
      <div className="grid items-start gap-5 lg:grid-cols-2">
        <section aria-labelledby="campaigns" className="flex flex-col gap-3 rounded-[24px] bg-surface p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="campaigns" className="text-lg font-extrabold">Campaigns</h2>
            <NewCampaignButton />
          </div>
          <CampaignList rows={(campaigns ?? []) as CampaignRow[]} />
        </section>
        <section aria-labelledby="subs" className="flex flex-col gap-3 rounded-[24px] bg-surface p-5">
          <h2 id="subs" className="text-lg font-extrabold">Newsletter subscribers</h2>
          <p className="text-sm"><strong>{active.count ?? 0}</strong> active · <strong>{pending.count ?? 0}</strong> awaiting confirmation · <strong>{unsub.count ?? 0}</strong> unsubscribed</p>
          {isAdmin && <ImportSubscribers />}
        </section>
      </div>
    </div>
  );
}
