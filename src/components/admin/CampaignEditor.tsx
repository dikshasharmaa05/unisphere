"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { ConfirmDialog } from "@/components/ui/Modal";
import { Input, Select, Textarea } from "@/components/ui/Input";
import { campaignAudienceCountAction, deleteCampaignAction, saveCampaignAction, scheduleCampaignAction, sendCampaignNowAction, sendTestCampaignAction } from "@/lib/automation/actions";
import { campaignEmail } from "@/lib/email/templates";
import { Feedback } from "./Feedback";
import { useAction } from "./useAction";

export type CampaignDraft = { id: string; name: string; subject: string; preheader: string | null; body: string; cta_label: string | null; cta_url: string | null; audience: string; status: string; scheduled_at: string | null };

const toLocal = (iso: string | null) => (iso ? new Date(new Date(iso).getTime() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : "");

export function CampaignEditor({ c, siteUrl }: { c: CampaignDraft; siteUrl: string }) {
  const router = useRouter();
  const { run, pending, feedback } = useAction();
  const [f, setF] = useState({ name: c.name, subject: c.subject, preheader: c.preheader ?? "", body: c.body, cta_label: c.cta_label ?? "", cta_url: c.cta_url ?? "", audience: c.audience });
  const [count, setCount] = useState<number | null>(null);
  const [when, setWhen] = useState(toLocal(c.scheduled_at));
  const [confirm, setConfirm] = useState(false);
  const editable = c.status === "draft" || c.status === "scheduled";
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));

  useEffect(() => {
    let live = true;
    campaignAudienceCountAction(f.audience).then((n) => live && setCount(n));
    return () => { live = false; };
  }, [f.audience]);

  const preview = useMemo(() => {
    const cta = f.cta_label && f.cta_url ? { label: f.cta_label, url: f.cta_url.startsWith("/") ? `${siteUrl}${f.cta_url}` : f.cta_url } : null;
    return campaignEmail({ subject: f.subject || "(no subject)", preheader: f.preheader, body: f.body || "Your message…", cta, siteUrl, unsubscribe: { url: `${siteUrl}/unsubscribe`, label: "Unsubscribe" } }).html;
  }, [f, siteUrl]);

  const save = () => saveCampaignAction({ id: c.id, ...f });
  return (
    <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,520px)]">
      <form className="flex flex-col gap-3 rounded-[24px] bg-surface p-5" onSubmit={(e) => { e.preventDefault(); run(save); }}>
        <fieldset disabled={!editable} className="flex flex-col gap-3">
          <Input label="Internal name" value={f.name} onChange={set("name")} maxLength={120} />
          <Input label="Subject" value={f.subject} onChange={set("subject")} maxLength={180} placeholder="e.g. Call for papers: Volume 2 — deadline [date]" />
          <Input label="Preview text (optional)" value={f.preheader} onChange={set("preheader")} maxLength={200} hint="Shown next to the subject in most inboxes." />
          <Textarea label="Message" value={f.body} onChange={set("body")} rows={10} hint="Plain text. Leave a blank line between paragraphs." />
          <div className="grid gap-3 sm:grid-cols-2">
            <Input label="Button label (optional)" value={f.cta_label} onChange={set("cta_label")} maxLength={60} placeholder="Submit your paper" />
            <Input label="Button link" value={f.cta_url} onChange={set("cta_url")} maxLength={500} placeholder="/submit or https://…" />
          </div>
          <Select label="Audience" value={f.audience} onChange={set("audience")} hint={count === null ? "Counting…" : `${count} recipient${count === 1 ? "" : "s"} (people who opted out are excluded)`}>
            <option value="subscribers">Newsletter subscribers</option>
            <option value="authors">Authors</option>
            <option value="reviewers">Reviewers</option>
            <option value="members">All members</option>
          </Select>
        </fieldset>
        <Feedback feedback={feedback} />
        {editable ? (
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={pending} className="h-11 rounded-full bg-bg px-5 text-sm font-bold hover:bg-line disabled:opacity-60">Save</button>
            <button type="button" disabled={pending} onClick={() => run(async () => { const r = await save(); return r.ok ? sendTestCampaignAction(c.id) : r; })} className="h-11 rounded-full bg-bg px-5 text-sm font-bold hover:bg-line disabled:opacity-60">Send me a test</button>
            <button type="button" disabled={pending || !count} onClick={() => setConfirm(true)} className="h-11 rounded-full bg-ink px-5 text-sm font-bold text-white disabled:opacity-60">Send now…</button>
            <span className="flex flex-wrap items-center gap-2">
              <label htmlFor="when" className="sr-only">Schedule for</label>
              <input id="when" type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} className="h-11 rounded-full bg-bg px-4 text-sm" />
              <button type="button" disabled={pending || !when} onClick={() => run(async () => { const r = await save(); return r.ok ? scheduleCampaignAction(c.id, new Date(when).toISOString()) : r; })} className="h-11 rounded-full bg-lime px-5 text-sm font-bold disabled:opacity-60">Schedule</button>
              {c.status === "scheduled" && <button type="button" disabled={pending} onClick={() => run(() => scheduleCampaignAction(c.id, null))} className="h-11 rounded-full px-4 text-sm font-bold text-teal-deep">Unschedule</button>}
            </span>
            <button type="button" disabled={pending} onClick={() => run(() => deleteCampaignAction(c.id), () => router.push("/admin/automation"))} className="ml-auto h-11 rounded-full px-4 text-sm font-bold text-[#a3123a]">Delete</button>
          </div>
        ) : (
          <p className="text-sm text-muted">This campaign was {c.status}. It can’t be edited.</p>
        )}
      </form>
      <section aria-label="Preview" className="rounded-[24px] bg-surface p-3">
        <p className="px-2 pb-2 text-xs font-bold text-muted">Preview</p>
        <iframe title="Campaign preview" sandbox="" srcDoc={preview} className="h-[680px] w-full rounded-[16px] border border-line bg-bg" />
      </section>
      <ConfirmDialog
        open={confirm}
        onClose={() => setConfirm(false)}
        onConfirm={() => run(async () => { const r = await save(); return r.ok ? sendCampaignNowAction(c.id) : r; }, () => router.refresh())}
        title="Send this campaign now?"
        body={`It goes to ${count ?? 0} recipient${count === 1 ? "" : "s"}. Every email includes an unsubscribe link. This can’t be undone.`}
        confirmLabel="Send now"
      />
    </div>
  );
}
