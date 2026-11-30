"use client";

import { useId, useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { Pill } from "@/components/ui/Pill";
import { retryEmailAction } from "@/lib/email/actions";
import { Feedback } from "./Feedback";
import { useAction } from "./useAction";

export type EmailRow = { id: string; created_at: string; to_email: string; template: string; subject: string; status: string; error: string | null; sent_at: string | null; body_html: string };

const TONE: Record<string, "seafoam" | "lime" | "pink" | "aqua" | "bg"> = { sent: "seafoam", queued: "aqua", logged: "lime", skipped: "bg", failed: "pink" };
const LABEL: Record<string, string> = { sent: "Sent", queued: "Sending", logged: "Recorded (not sent)", skipped: "Skipped", failed: "Failed" };
const when = (d: string) => new Date(d).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export function EmailLog({ rows, canSend }: { rows: EmailRow[]; canSend: boolean }) {
  const { run, pending, feedback } = useAction();
  const [preview, setPreview] = useState<EmailRow | null>(null);
  const id = useId();
  return (
    <div className="flex flex-col gap-3">
      <Feedback feedback={feedback} />
      <ul className="flex flex-col gap-2" aria-label="Emails">
        {rows.map((r) => (
          <li key={r.id} className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 rounded-[20px] bg-surface px-5 py-3.5">
            <Pill tone={TONE[r.status] ?? "bg"} size="xs">
              {LABEL[r.status] ?? r.status}
            </Pill>
            <span className="font-mono text-[11px] text-muted">{when(r.created_at)}</span>
            <span className="min-w-0 flex-[1_1_260px]">
              <span className="block truncate text-sm font-bold">{r.subject}</span>
              <span className="block truncate text-xs text-muted">
                To {r.to_email} · {r.template}
                {r.error ? ` · ${r.error}` : ""}
              </span>
            </span>
            <span className="flex gap-1.5">
              <button type="button" onClick={() => setPreview(r)} className="min-h-11 rounded-full bg-bg px-4 text-xs font-bold hover:bg-line" aria-label={`Preview email: ${r.subject}`}>
                Preview
              </button>
              {canSend && (r.status === "failed" || r.status === "logged") && (
                <button type="button" disabled={pending} onClick={() => run(() => retryEmailAction(r.id))} className="min-h-11 rounded-full bg-ink px-4 text-xs font-bold text-white disabled:opacity-60">
                  {r.status === "failed" ? "Retry" : "Send now"}
                </button>
              )}
            </span>
          </li>
        ))}
      </ul>
      <Modal open={!!preview} onClose={() => setPreview(null)} labelledBy={id} size="lg">
        <div className="flex flex-col gap-3 p-5 sm:p-7">
          <h2 id={id} className="pr-12 text-lg font-extrabold [overflow-wrap:anywhere]">
            {preview?.subject}
          </h2>
          <p className="text-xs text-muted [overflow-wrap:anywhere]">To {preview?.to_email}</p>
          {/* sandbox="": no scripts, no same-origin — the body is already escaped, this is defence in depth */}
          {preview && <iframe title="Email preview" sandbox="" srcDoc={preview.body_html} className="h-[min(70vh,640px)] w-full rounded-[16px] border border-line bg-bg" />}
        </div>
      </Modal>
    </div>
  );
}
