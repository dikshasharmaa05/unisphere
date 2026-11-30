"use client";

import { useState, useTransition } from "react";
import { updateNotificationsAction } from "@/lib/auth/actions";

/** Opt-outs for non-essential email. Submission, review and decision emails are always sent. */
export function NotificationsForm({ comments, editorial, isEditor }: { comments: boolean; editorial: boolean; isEditor: boolean }) {
  const [c, setC] = useState(comments);
  const [e, setE] = useState(editorial);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const save = (next: { comments: boolean; editorial: boolean }) =>
    start(async () => {
      const r = await updateNotificationsAction(next);
      setMsg({ ok: r.ok, text: r.message });
    });
  return (
    <div className="flex flex-col gap-1" aria-busy={pending}>
      <label className="flex min-h-11 cursor-pointer items-start gap-3 py-1.5 text-[13px]">
        <input
          type="checkbox"
          checked={c}
          onChange={(ev) => {
            setC(ev.target.checked);
            save({ comments: ev.target.checked, editorial: e });
          }}
          className="mt-0.5 size-[18px] shrink-0 accent-teal-deep"
        />
        <span>
          <span className="block font-bold">Discussion</span>
          <span className="text-muted">When your comment is approved or not, and when someone replies to you.</span>
        </span>
      </label>
      {isEditor && (
        <label className="flex min-h-11 cursor-pointer items-start gap-3 py-1.5 text-[13px]">
          <input
            type="checkbox"
            checked={e}
            onChange={(ev) => {
              setE(ev.target.checked);
              save({ comments: c, editorial: ev.target.checked });
            }}
            className="mt-0.5 size-[18px] shrink-0 accent-teal-deep"
          />
          <span>
            <span className="block font-bold">Editorial desk</span>
            <span className="text-muted">New submissions, submitted reviews and change requests.</span>
          </span>
        </label>
      )}
      <p className="mt-1 text-xs text-muted">Emails about your own submissions, reviews and decisions are always sent.</p>
      {msg && (
        <p role="status" className={msg.ok ? "text-xs text-teal-deep" : "text-xs text-[#a3123a]"}>
          {msg.text}
        </p>
      )}
    </div>
  );
}
