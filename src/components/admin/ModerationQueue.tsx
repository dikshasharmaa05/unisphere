"use client";

import Link from "next/link";
import { useId, useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { Pill } from "@/components/ui/Pill";
import { moderateCommentAction } from "@/lib/comments/actions";
import type { QueueFilter, QueueItem } from "@/lib/comments/queries";
import { cn } from "@/lib/cn";
import { Feedback } from "./Feedback";
import { useAction } from "./useAction";

const when = (d: string) => new Date(d).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

export function ModerationQueue({ items, filter }: { items: QueueItem[]; filter: QueueFilter }) {
  const { run, pending, feedback } = useAction();
  const [rejecting, setRejecting] = useState<QueueItem | null>(null);
  return (
    <div className="flex flex-col gap-3">
      <Feedback feedback={feedback} />
      <ul className="flex flex-col gap-3" aria-label="Comments">
        {items.map((c) => (
          <li key={c.id}>
            <article className="flex min-w-0 flex-col gap-3 rounded-[24px] bg-surface p-5" aria-label={`Comment by ${c.author_name}`}>
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
                <Link href={`/articles/${c.article_slug}#discussion`} target="_blank" className="max-w-full truncate font-bold text-teal-deep underline underline-offset-2">
                  Paper {c.paper_no}: {c.article_title}
                </Link>
                <span className="font-mono">{when(c.created_at)}</span>
                {c.parent_id && <Pill tone="bg" size="xs">Reply</Pill>}
                {c.report_count > 0 && (
                  <Pill tone="pink" size="xs">
                    Reported ×{c.report_count}
                  </Pill>
                )}
              </div>
              <p className="text-sm [overflow-wrap:anywhere]">
                <strong>{c.author_name}</strong>
                <span className="text-muted">
                  {c.author_email ? ` · ${c.author_email}` : ""}
                  {c.author_affiliation ? ` · ${c.author_affiliation}` : ""}
                </span>
              </p>
              {c.parent_body && (
                <blockquote className="border-l-2 border-line pl-3 text-xs leading-relaxed text-muted [overflow-wrap:anywhere]">
                  In reply to: {c.parent_body.length > 220 ? `${c.parent_body.slice(0, 219)}…` : c.parent_body}
                </blockquote>
              )}
              <p className="whitespace-pre-line rounded-[16px] bg-bg p-4 text-[15px] leading-relaxed [overflow-wrap:anywhere]">{c.body}</p>
              {c.report_reasons.length > 0 && (
                <ul className="flex flex-col gap-1 text-xs text-ink-soft [overflow-wrap:anywhere]">
                  {c.report_reasons.map((r, i) => (
                    <li key={i}>
                      <span className="font-bold">Report:</span> {r}
                    </li>
                  ))}
                </ul>
              )}
              {c.moderated_at && (
                <p className="text-xs text-muted">
                  {c.status === "approved" ? "Approved" : "Rejected"} {when(c.moderated_at)}
                  {c.moderator_name ? ` by ${c.moderator_name}` : ""}
                  {c.moderation_note ? ` — “${c.moderation_note}”` : ""}
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                {(filter === "pending" || filter === "reported" || filter === "rejected") && (
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => run(() => moderateCommentAction({ commentId: c.id, approve: true }))}
                    className="h-11 rounded-full bg-ink px-5 text-sm font-bold text-white disabled:opacity-60"
                    aria-label={`${filter === "reported" ? "Keep" : "Approve"} comment by ${c.author_name}`}
                  >
                    {filter === "reported" ? "Keep (dismiss reports)" : filter === "rejected" ? "Approve after all" : "Approve"}
                  </button>
                )}
                {filter !== "rejected" && (
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => setRejecting(c)}
                    className={cn("h-11 rounded-full px-5 text-sm font-bold disabled:opacity-60", filter === "pending" ? "bg-bg hover:bg-line" : "bg-pink text-[#7a1631]")}
                    aria-label={`${filter === "pending" ? "Reject" : "Remove"} comment by ${c.author_name}`}
                  >
                    {filter === "pending" ? "Reject" : "Remove"}
                  </button>
                )}
              </div>
            </article>
          </li>
        ))}
      </ul>
      <RejectDialog
        target={rejecting}
        pending={pending}
        onClose={() => setRejecting(null)}
        onSubmit={(note) => rejecting && run(() => moderateCommentAction({ commentId: rejecting.id, approve: false, note }), () => setRejecting(null))}
      />
    </div>
  );
}

function RejectDialog({ target, pending, onClose, onSubmit }: { target: QueueItem | null; pending: boolean; onClose: () => void; onSubmit: (note: string) => void }) {
  const id = useId();
  const [note, setNote] = useState("");
  return (
    <Modal open={!!target} onClose={onClose} labelledBy={id} size="sm">
      <form
        className="p-7 sm:p-8"
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit(note);
          setNote("");
        }}
      >
        <h2 id={id} className="pr-10 text-2xl font-extrabold tracking-[-0.03em]">
          {target?.status === "approved" ? "Remove this comment?" : "Reject this comment?"}
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-muted">It’s hidden from readers. The commenter sees your note next to their comment.</p>
        <label htmlFor={`${id}-n`} className="mt-5 block text-[13px] font-bold">
          Note to the commenter <span className="font-normal text-muted">(optional)</span>
        </label>
        <textarea
          id={`${id}-n`}
          rows={3}
          maxLength={1000}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="e.g. Please keep comments about the research."
          className="mt-2 w-full resize-y rounded-[16px] bg-bg px-4 py-3 text-sm outline-none focus:outline-2 focus:outline-teal-deep"
        />
        <div className="mt-5 flex flex-wrap justify-end gap-2.5">
          <button type="button" onClick={onClose} className="h-12 rounded-full bg-bg px-5 text-sm font-bold hover:bg-line">
            Cancel
          </button>
          <button type="submit" disabled={pending} className="h-12 rounded-full bg-pink px-5 text-sm font-bold text-[#7a1631] disabled:opacity-60">
            {pending ? "Saving…" : target?.status === "approved" ? "Remove" : "Reject"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
