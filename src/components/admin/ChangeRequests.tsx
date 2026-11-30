"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { Input, Textarea } from "@/components/ui/Input";
import { ConfirmDialog, Modal } from "@/components/ui/Modal";
import { Pill } from "@/components/ui/Pill";
import { decideChangeRequestAction, discardCorrectionAction, publishCorrectionAction, saveCorrectionMetaAction } from "@/lib/changes/actions";
import type { ChangeFilter, ChangeItem, CorrectionDraft } from "@/lib/changes/queries";
import { cn } from "@/lib/cn";
import { Feedback } from "./Feedback";
import { useAction } from "./useAction";

const when = (d: string) => new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

export function TypePill({ type }: { type: ChangeItem["type"] }) {
  return (
    <Pill tone={type === "withdrawal" ? "pink" : "aqua"} size="xs">
      {type === "withdrawal" ? "Withdrawal" : "Correction"}
    </Pill>
  );
}

export function RequestBody({ c }: { c: Pick<ChangeItem, "reason" | "proposed_changes" | "type"> }) {
  return (
    <div className="flex flex-col gap-2">
      <div className="rounded-[16px] bg-bg p-4">
        <p className="eyebrow text-muted">Reason</p>
        <p className="mt-1 whitespace-pre-line text-[15px] leading-relaxed [overflow-wrap:anywhere]">{c.reason}</p>
      </div>
      {c.type === "correction" && c.proposed_changes && (
        <div className="rounded-[16px] bg-aqua p-4">
          <p className="eyebrow text-muted">Proposed changes</p>
          <p className="mt-1 whitespace-pre-line text-[15px] leading-relaxed [overflow-wrap:anywhere]">{c.proposed_changes}</p>
        </div>
      )}
    </div>
  );
}

export function ChangeQueue({ items, filter }: { items: ChangeItem[]; filter: ChangeFilter }) {
  const router = useRouter();
  const { run, pending, feedback } = useAction();
  const [deciding, setDeciding] = useState<{ item: ChangeItem; approve: boolean } | null>(null);
  const [discarding, setDiscarding] = useState<ChangeItem | null>(null);
  return (
    <div className="flex flex-col gap-3">
      <Feedback feedback={feedback} />
      <ul className="flex flex-col gap-3" aria-label="Change requests">
        {items.map((c) => (
          <li key={c.id}>
            <article className="flex min-w-0 flex-col gap-3 rounded-[24px] bg-surface p-5" aria-label={`${c.type} request for paper ${c.paper_no}`}>
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
                <TypePill type={c.type} />
                <Link href={`/articles/${c.article_slug}`} target="_blank" className="max-w-full truncate font-bold text-teal-deep underline underline-offset-2">
                  Paper {c.paper_no}: {c.article_title}
                </Link>
                <span className="font-mono">v{c.current_version}</span>
                <span className="font-mono">{when(c.created_at)}</span>
                {c.withdrawn && <Pill tone="pink" size="xs">Withdrawn</Pill>}
              </div>
              <p className="text-sm [overflow-wrap:anywhere]">
                <strong>{c.requester_name}</strong>
                <span className="text-muted">{c.requester_email ? ` · ${c.requester_email}` : ""}</span>
              </p>
              <RequestBody c={c} />
              {c.decided_at && (
                <p className="text-xs text-muted [overflow-wrap:anywhere]">
                  {c.status === "rejected" ? "Declined" : c.status === "completed" ? "Completed" : "Approved"} {when(c.decided_at)}
                  {c.decider_name ? ` by ${c.decider_name}` : ""}
                  {c.decision_note ? ` — “${c.decision_note}”` : ""}
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                {filter === "pending" && (
                  <>
                    <button type="button" disabled={pending} onClick={() => setDeciding({ item: c, approve: true })} className="h-11 rounded-full bg-ink px-5 text-sm font-bold text-white disabled:opacity-60">
                      {c.type === "withdrawal" ? "Approve withdrawal…" : "Approve & start correction…"}
                    </button>
                    <button type="button" disabled={pending} onClick={() => setDeciding({ item: c, approve: false })} className="h-11 rounded-full bg-bg px-5 text-sm font-bold hover:bg-line disabled:opacity-60">
                      Decline…
                    </button>
                  </>
                )}
                {filter === "in_progress" && c.type === "correction" && (
                  <>
                    <Link href={`/admin/change-requests/${c.id}`} className="inline-flex h-11 items-center rounded-full bg-ink px-5 text-sm font-bold text-white">
                      Edit correction (v{c.draft_version ?? "?"})
                    </Link>
                    <button type="button" disabled={pending} onClick={() => setDiscarding(c)} className="h-11 rounded-full bg-bg px-5 text-sm font-bold hover:bg-line disabled:opacity-60">
                      Discard…
                    </button>
                  </>
                )}
              </div>
            </article>
          </li>
        ))}
      </ul>
      <NoteDialog
        open={!!deciding}
        title={!deciding ? "" : !deciding.approve ? "Decline this request?" : deciding.item.type === "withdrawal" ? "Withdraw this paper?" : "Approve this correction?"}
        body={
          !deciding
            ? ""
            : !deciding.approve
              ? "The author sees your note on their dashboard and on the article page."
              : deciding.item.type === "withdrawal"
                ? "The paper is marked withdrawn immediately. It stays on record (abstract, citation, history) with your notice at the top, and discussion closes. This can’t be undone from the desk."
                : "A draft copy of the current version opens for you to edit. Nothing changes publicly until you publish the correction."
        }
        label={deciding?.approve && deciding.item.type === "withdrawal" ? "Public withdrawal notice" : "Note to the author"}
        placeholder={deciding?.approve && deciding.item.type === "withdrawal" ? "e.g. Withdrawn at the authors’ request due to an error in the analysis." : "Optional"}
        confirmLabel={!deciding ? "" : !deciding.approve ? "Decline" : deciding.item.type === "withdrawal" ? "Withdraw paper" : "Approve & open draft"}
        danger={!!deciding && deciding.approve && deciding.item.type === "withdrawal"}
        pending={pending}
        onClose={() => setDeciding(null)}
        onSubmit={(note) => {
          if (!deciding) return;
          const { item, approve } = deciding;
          run(
            () => decideChangeRequestAction({ requestId: item.id, approve, note }),
            () => {
              setDeciding(null);
              if (approve && item.type === "correction") router.push(`/admin/change-requests/${item.id}`);
            },
          );
        }}
      />
      <NoteDialog
        open={!!discarding}
        title="Discard this correction?"
        body="The draft is deleted and the request is marked declined. The public version doesn’t change."
        label="Note to the author"
        placeholder="Optional"
        confirmLabel="Discard"
        danger
        pending={pending}
        onClose={() => setDiscarding(null)}
        onSubmit={(note) => discarding && run(() => discardCorrectionAction({ requestId: discarding.id, note }), () => setDiscarding(null))}
      />
    </div>
  );
}

function NoteDialog({ open, title, body, label, placeholder, confirmLabel, danger, pending, onClose, onSubmit }: { open: boolean; title: string; body: string; label: string; placeholder: string; confirmLabel: string; danger?: boolean; pending: boolean; onClose: () => void; onSubmit: (note: string) => void }) {
  const id = useId();
  const [note, setNote] = useState("");
  return (
    <Modal open={open} onClose={onClose} labelledBy={id} size="sm">
      <form
        className="p-7 sm:p-8"
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit(note);
          setNote("");
        }}
      >
        <h2 id={id} className="pr-10 text-2xl font-extrabold tracking-[-0.03em]">
          {title}
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-muted">{body}</p>
        <label htmlFor={`${id}-n`} className="mt-5 block text-[13px] font-bold">
          {label}
        </label>
        <textarea
          id={`${id}-n`}
          rows={3}
          maxLength={5000}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder={placeholder}
          className="mt-2 w-full resize-y rounded-[16px] bg-bg px-4 py-3 text-sm outline-none focus:outline-2 focus:outline-teal-deep"
        />
        <div className="mt-5 flex flex-wrap justify-end gap-2.5">
          <button type="button" onClick={onClose} className="h-12 rounded-full bg-bg px-5 text-sm font-bold hover:bg-line">
            Cancel
          </button>
          <button type="submit" disabled={pending} className={cn("h-12 rounded-full px-5 text-sm font-bold disabled:opacity-60", danger ? "bg-pink text-[#7a1631]" : "bg-ink text-white")}>
            {pending ? "Saving…" : confirmLabel}
          </button>
        </div>
      </form>
    </Modal>
  );
}

/** Editors: correction draft — details form + publish/discard. (Body editing uses FullTextPanel.) */
export function CorrectionEditor({ item, draft }: { item: ChangeItem; draft: CorrectionDraft }) {
  const router = useRouter();
  const { run, pending, feedback } = useAction();
  const [title, setTitle] = useState(draft.title);
  const [abstract, setAbstract] = useState(draft.abstract);
  const [keywords, setKeywords] = useState(draft.keywords.join(", "));
  const [confirm, setConfirm] = useState(false);
  const kw = keywords
    .split(",")
    .map((k) => k.trim())
    .filter(Boolean);
  return (
    <section aria-labelledby="draft-title" className="flex flex-col gap-3 rounded-[24px] bg-surface p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="draft-title" className="text-lg font-extrabold">
          Corrected version (v{draft.version}) — draft
        </h2>
        <span className="text-xs text-muted">Not public until you publish</span>
      </div>
      <Input label="Title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={500} />
      <Textarea label="Abstract" value={abstract} onChange={(e) => setAbstract(e.target.value)} rows={7} hint={`${abstract.trim().length} characters (min 50)`} />
      <Input label="Keywords (comma-separated, up to 10)" value={keywords} onChange={(e) => setKeywords(e.target.value)} />
      <Feedback feedback={feedback} />
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={pending} onClick={() => run(() => saveCorrectionMetaAction({ versionId: draft.id, title, abstract, keywords: kw }))} className="h-12 rounded-full bg-bg px-5 text-sm font-bold hover:bg-line disabled:opacity-60">
          Save details
        </button>
        <button type="button" disabled={pending} onClick={() => setConfirm(true)} className="h-12 rounded-full bg-ink px-6 text-sm font-bold text-white disabled:opacity-60">
          Publish correction
        </button>
      </div>
      <ConfirmDialog
        open={confirm}
        onClose={() => setConfirm(false)}
        onConfirm={() =>
          run(
            async () => {
              const saved = await saveCorrectionMetaAction({ versionId: draft.id, title, abstract, keywords: kw });
              if (!saved.ok) return saved;
              return publishCorrectionAction(item.id);
            },
            () => router.push("/admin/change-requests?tab=completed"),
          )
        }
        title="Publish this correction?"
        body={`Version ${draft.version} becomes the public version of paper ${item.paper_no}, marked “Corrected”. Version ${item.current_version} stays readable in the version history. Save the full text below first if you changed it.`}
        confirmLabel="Publish"
      />
    </section>
  );
}
