"use client";

import { useState, useTransition } from "react";
import { updateMemberEmailsAction } from "@/lib/automation/actions";

type Freq = "immediate" | "weekly" | "monthly";

/** Newsletter (members skip double opt-in — their email is verified), reminders, announcements. */
export function EmailSettingsForm({ newsletter, reminders, announcements }: { newsletter: Freq | null; reminders: boolean; announcements: boolean }) {
  const [nl, setNl] = useState<Freq | "off">(newsletter ?? "off");
  const [rem, setRem] = useState(reminders);
  const [ann, setAnn] = useState(announcements);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const save = (next: { nl: Freq | "off"; rem: boolean; ann: boolean }) =>
    start(async () => {
      const r = await updateMemberEmailsAction({ newsletter: next.nl === "off" ? null : next.nl, reminders: next.rem, announcements: next.ann });
      setMsg({ ok: r.ok, text: r.message });
    });
  return (
    <div className="flex flex-col gap-1" aria-busy={pending}>
      <label htmlFor="nl-freq" className="pt-1.5 text-[13px] font-bold">Newsletter</label>
      <select
        id="nl-freq"
        value={nl}
        onChange={(e) => {
          const v = e.target.value as Freq | "off";
          setNl(v);
          save({ nl: v, rem, ann });
        }}
        className="h-11 rounded-[14px] bg-bg px-3 text-[13px] font-semibold"
      >
        <option value="off">Off</option>
        <option value="immediate">Each new paper</option>
        <option value="weekly">Weekly digest</option>
        <option value="monthly">Monthly digest</option>
      </select>
      <label className="mt-1 flex min-h-11 cursor-pointer items-start gap-3 py-1.5 text-[13px]">
        <input type="checkbox" checked={rem} onChange={(e) => { setRem(e.target.checked); save({ nl, rem: e.target.checked, ann }); }} className="mt-0.5 size-[18px] shrink-0 accent-teal-deep" />
        <span>
          <span className="block font-bold">Reminders</span>
          <span className="text-muted">Unfinished drafts and revisions waiting for you.</span>
        </span>
      </label>
      <label className="flex min-h-11 cursor-pointer items-start gap-3 py-1.5 text-[13px]">
        <input type="checkbox" checked={ann} onChange={(e) => { setAnn(e.target.checked); save({ nl, rem, ann: e.target.checked }); }} className="mt-0.5 size-[18px] shrink-0 accent-teal-deep" />
        <span>
          <span className="block font-bold">Journal announcements</span>
          <span className="text-muted">Calls for papers and occasional news from the editors.</span>
        </span>
      </label>
      {msg && <p role="status" className={msg.ok ? "text-xs text-teal-deep" : "text-xs text-[#a3123a]"}>{msg.text}</p>}
    </div>
  );
}
