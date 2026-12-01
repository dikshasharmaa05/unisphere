"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { importSubscribersAction, runAutomationNowAction, saveAutomationAction, saveCampaignAction } from "@/lib/automation/actions";
import type { AutomationSettings } from "@/lib/automation/settings";
import { cn } from "@/lib/cn";
import { Feedback } from "./Feedback";
import { useAction } from "./useAction";

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const toList = (s: string) => s.split(/[,\s]+/).map((x) => Number(x)).filter((n) => Number.isInteger(n) && n > 0);

export function RunNowButton() {
  const { run, pending, feedback } = useAction();
  return (
    <div className="flex flex-col items-start gap-2">
      <button type="button" disabled={pending} onClick={() => run(() => runAutomationNowAction())} className="h-11 rounded-full bg-ink px-5 text-sm font-bold text-white disabled:opacity-60">
        {pending ? "Running…" : "Run now"}
      </button>
      <Feedback feedback={feedback} />
    </div>
  );
}

function Toggle({ checked, disabled, onChange, label, help }: { checked: boolean; disabled: boolean; onChange: (v: boolean) => void; label: string; help: string }) {
  return (
    <label className="flex min-h-11 cursor-pointer items-start gap-3 text-sm">
      <input type="checkbox" disabled={disabled} checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 size-[18px] shrink-0 accent-teal-deep" />
      <span><span className="block font-bold">{label}</span><span className="text-xs text-muted">{help}</span></span>
    </label>
  );
}

export function AutomationSettingsForm({ initial, canEdit }: { initial: AutomationSettings; canEdit: boolean }) {
  const { run, pending, feedback } = useAction();
  const [s, setS] = useState(initial);
  const [rev, setRev] = useState(initial.revision_days.join(", "));
  const [dr, setDr] = useState(initial.draft_days.join(", "));
  const set = <K extends keyof AutomationSettings>(k: K, v: AutomationSettings[K]) => setS((x) => ({ ...x, [k]: v }));
  const num = "h-10 w-20 rounded-[12px] bg-bg px-3 text-sm";
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => saveAutomationAction({ ...s, revision_days: toList(rev), draft_days: toList(dr) }));
      }}
    >
      <fieldset disabled={!canEdit} className="grid gap-4 md:grid-cols-2">
        <div className="flex flex-col gap-2 rounded-[20px] bg-bg/60 p-4">
          <Toggle checked={s.reviewer_reminders} disabled={!canEdit} onChange={(v) => set("reviewer_reminders", v)} label="Reviewer reminders" help="Before the due date, then repeatedly while overdue." />
          <div className="flex flex-wrap items-center gap-2 pl-8 text-xs">
            <input aria-label="Days before due date" type="number" min={0} max={30} value={s.reviewer_days_before} onChange={(e) => set("reviewer_days_before", Number(e.target.value))} className={num} /> days before ·
            every <input aria-label="Repeat every N days when overdue" type="number" min={1} max={60} value={s.reviewer_overdue_every} onChange={(e) => set("reviewer_overdue_every", Number(e.target.value))} className={num} /> days when overdue
          </div>
        </div>
        <div className="flex flex-col gap-2 rounded-[20px] bg-bg/60 p-4">
          <Toggle checked={s.revision_reminders} disabled={!canEdit} onChange={(v) => set("revision_reminders", v)} label="Revision reminders" help="Authors asked to revise who haven’t yet." />
          <label className="pl-8 text-xs">After days <input aria-label="Revision reminder days" value={rev} onChange={(e) => setRev(e.target.value)} className="ml-2 h-10 w-32 rounded-[12px] bg-bg px-3 text-sm" /></label>
        </div>
        <div className="flex flex-col gap-2 rounded-[20px] bg-bg/60 p-4">
          <Toggle checked={s.draft_reminders} disabled={!canEdit} onChange={(v) => set("draft_reminders", v)} label="Unfinished draft reminders" help="Drafts not submitted, counted from the last edit." />
          <label className="pl-8 text-xs">After days <input aria-label="Draft reminder days" value={dr} onChange={(e) => setDr(e.target.value)} className="ml-2 h-10 w-32 rounded-[12px] bg-bg px-3 text-sm" /></label>
        </div>
        <div className="flex flex-col gap-2 rounded-[20px] bg-bg/60 p-4">
          <Toggle checked={s.editor_digest} disabled={!canEdit} onChange={(v) => set("editor_digest", v)} label="Weekly editor digest" help="What’s waiting in the desk, to editors and admins." />
          <label className="pl-8 text-xs">On
            <select aria-label="Editor digest day" value={s.editor_digest_weekday} onChange={(e) => set("editor_digest_weekday", Number(e.target.value))} className="ml-2 h-10 rounded-[12px] bg-bg px-2 text-sm">{WEEKDAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}</select>
          </label>
        </div>
        <div className="flex flex-col gap-2 rounded-[20px] bg-bg/60 p-4">
          <Toggle checked={s.newsletter} disabled={!canEdit} onChange={(v) => set("newsletter", v)} label="Newsletter" help="New-paper alerts and weekly / monthly digests to subscribers." />
          <div className="flex flex-wrap items-center gap-2 pl-8 text-xs">
            Weekly on <select aria-label="Weekly digest day" value={s.weekly_digest_weekday} onChange={(e) => set("weekly_digest_weekday", Number(e.target.value))} className="h-10 rounded-[12px] bg-bg px-2 text-sm">{WEEKDAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}</select>
            · monthly on day <input aria-label="Monthly digest day" type="number" min={1} max={28} value={s.monthly_digest_day} onChange={(e) => set("monthly_digest_day", Number(e.target.value))} className={num} />
          </div>
        </div>
        <div className="flex flex-col gap-2 rounded-[20px] bg-bg/60 p-4">
          <Toggle checked={s.welcome} disabled={!canEdit} onChange={(v) => set("welcome", v)} label="Welcome email" help="Sent once to new accounts after they verify." />
        </div>
      </fieldset>
      <Feedback feedback={feedback} />
      {canEdit ? (
        <button type="submit" disabled={pending} className="h-11 w-max rounded-full bg-ink px-5 text-sm font-bold text-white disabled:opacity-60">Save settings</button>
      ) : (
        <p className="text-xs text-muted">Only admins can change these settings.</p>
      )}
    </form>
  );
}

export function ImportSubscribers() {
  const { run, pending, feedback } = useAction();
  const [text, setText] = useState("");
  return (
    <form className="flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); run(() => importSubscribersAction(text), () => setText("")); }}>
      <label htmlFor="import" className="text-sm font-bold">Import contacts</label>
      <textarea id="import" rows={4} value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste email addresses (one per line, or comma-separated)" className="rounded-[16px] bg-bg px-4 py-3 text-sm outline-none focus:outline-2 focus:outline-teal-deep" />
      <p className="text-xs text-muted">Each address gets a confirmation email and joins only after confirming (consent first).</p>
      <Feedback feedback={feedback} />
      <button type="submit" disabled={pending || !text.trim()} className="h-11 w-max rounded-full bg-bg px-5 text-sm font-bold hover:bg-line disabled:opacity-50">Send confirmations</button>
    </form>
  );
}

export function NewCampaignButton() {
  const router = useRouter();
  const { run, pending, feedback } = useAction();
  return (
    <div className="flex flex-col items-start gap-2">
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          run(async () => {
            const r = await saveCampaignAction({ name: `Campaign ${new Date().toLocaleDateString("en-GB")}`, subject: "", body: "", audience: "subscribers" });
            if (r.ok && r.id) router.push(`/admin/automation/campaigns/${r.id}`);
            return r;
          })
        }
        className="h-11 rounded-full bg-ink px-5 text-sm font-bold text-white disabled:opacity-60"
      >
        + New campaign
      </button>
      <Feedback feedback={feedback} />
    </div>
  );
}

export type CampaignRow = { id: string; name: string; subject: string; audience: string; status: string; scheduled_at: string | null; sent_at: string | null; recipients: number };
const AUD: Record<string, string> = { subscribers: "Newsletter subscribers", authors: "Authors", reviewers: "Reviewers", members: "All members" };
const when = (d: string) => new Date(d).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

export function CampaignList({ rows }: { rows: CampaignRow[] }) {
  if (!rows.length) return <p className="rounded-[20px] bg-bg p-5 text-sm text-muted">No campaigns yet. Write a call for papers or an announcement.</p>;
  return (
    <ul className="flex flex-col gap-2" aria-label="Campaigns">
      {rows.map((c) => (
        <li key={c.id}>
          <Link href={`/admin/automation/campaigns/${c.id}`} className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 rounded-[18px] bg-bg px-4 py-3 hover:bg-line">
            <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-bold capitalize", c.status === "sent" ? "bg-seafoam" : c.status === "scheduled" ? "bg-lime" : "bg-surface")}>{c.status}</span>
            <span className="min-w-0 flex-[1_1_220px]">
              <span className="block truncate text-sm font-bold">{c.subject || c.name}</span>
              <span className="block truncate text-xs text-muted">
                {AUD[c.audience]}
                {c.status === "sent" && c.sent_at ? ` · sent ${when(c.sent_at)} to ${c.recipients}` : c.status === "scheduled" && c.scheduled_at ? ` · ${when(c.scheduled_at)}` : ""}
              </span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
