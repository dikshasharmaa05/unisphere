"use client";

import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { useAuthModal } from "@/components/auth/AuthModal";
import { ConfirmDialog, Modal } from "@/components/ui/Modal";
import { Pill } from "@/components/ui/Pill";
import { cn } from "@/lib/cn";
import { deleteCommentAction, postCommentAction, reportCommentAction } from "@/lib/comments/actions";
import type { ArticleComment, CommentThread } from "@/lib/comments/queries";

const TONES = ["bg-seafoam", "bg-lime", "bg-pink", "bg-aqua", "bg-stone"];
const toneFor = (name: string) => TONES[[...name].reduce((a, c) => a + c.charCodeAt(0), 0) % TONES.length];
const initials = (n: string) =>
  n
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("") || "R";
const when = (d: string) => new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
const ROLE_LABEL = { author: "Author of this paper", editor: "Editor", reader: "Reader" } as const;
const MAX = 5000;

type Props = { articleId: string; slug: string; threads: CommentThread[]; signedIn: boolean; closed: boolean };

export function Discussion({ articleId, slug, threads, signedIn, closed }: Props) {
  const router = useRouter();
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [reporting, setReporting] = useState<ArticleComment | null>(null);
  const [deleting, setDeleting] = useState<ArticleComment | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const approvedCount = threads.reduce((n, t) => n + (t.status === "approved" ? 1 : 0) + t.replies.filter((r) => r.status === "approved").length, 0);

  const remove = (c: ArticleComment) =>
    start(async () => {
      const r = await deleteCommentAction(c.id, slug);
      setNotice(r.ok ? { ok: true, text: r.message } : { ok: false, text: r.error });
      if (r.ok) router.refresh();
    });

  return (
    <section aria-labelledby="discussion" className="rounded-[32px] bg-surface p-[clamp(22px,3.4vw,44px)]">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="discussion" className="scroll-mt-6 text-[22px] font-extrabold tracking-[-0.02em]">
          Discussion{approvedCount > 0 && <span className="ml-2 font-mono text-sm font-normal text-muted">{approvedCount}</span>}
        </h2>
      </div>
      <p className="mt-1.5 text-[13px] text-muted">Comments are moderated and visible after editor approval.</p>

      {notice && (
        <p role={notice.ok ? "status" : "alert"} className={cn("mt-4 rounded-[16px] px-4 py-3 text-sm", notice.ok ? "bg-aqua" : "bg-pink")}>
          {notice.text}
        </p>
      )}

      {threads.length > 0 ? (
        <ol className="mt-5 flex flex-col gap-3.5">
          {threads.map((t) => (
            <li key={t.id}>
              <CommentCard
                c={t}
                canReply={signedIn && !closed && t.status === "approved"}
                onReply={() => setReplyTo(replyTo === t.id ? null : t.id)}
                onReport={() => setReporting(t)}
                onDelete={() => setDeleting(t)}
                signedIn={signedIn}
              />
              {(t.replies.length > 0 || replyTo === t.id) && (
                <ol className="ml-[clamp(18px,5vw,54px)] mt-2.5 flex flex-col gap-2.5 border-l-2 border-line pl-[clamp(10px,2vw,18px)]">
                  {t.replies.map((r) => (
                    <li key={r.id}>
                      <CommentCard c={r} canReply={false} onReport={() => setReporting(r)} onDelete={() => setDeleting(r)} signedIn={signedIn} />
                    </li>
                  ))}
                  {replyTo === t.id && (
                    <li>
                      <Composer
                        articleId={articleId}
                        slug={slug}
                        parentId={t.id}
                        label={`Reply to ${t.author_name}`}
                        autoFocus
                        onDone={(text) => {
                          setReplyTo(null);
                          setNotice({ ok: true, text });
                        }}
                        onCancel={() => setReplyTo(null)}
                      />
                    </li>
                  )}
                </ol>
              )}
            </li>
          ))}
        </ol>
      ) : (
        <p className="mt-5 rounded-[22px] bg-bg p-5 text-sm text-muted">{closed ? "No comments." : "No comments yet — start the discussion."}</p>
      )}

      <div className="mt-6">
        {closed ? (
          <p className="rounded-[18px] bg-bg p-4 text-sm text-muted">Discussion is closed because this paper was withdrawn.</p>
        ) : signedIn ? (
          <Composer articleId={articleId} slug={slug} label="Add a comment" onDone={(text) => setNotice({ ok: true, text })} />
        ) : (
          <SignedOutComposer slug={slug} />
        )}
      </div>

      <ReportDialog target={reporting} slug={slug} onClose={() => setReporting(null)} onDone={(n) => setNotice(n)} />
      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        onConfirm={() => deleting && remove(deleting)}
        title="Delete this comment?"
        body="It hasn’t been published yet. This can’t be undone."
        confirmLabel={pending ? "Deleting…" : "Delete"}
        tone="danger"
      />
    </section>
  );
}

function CommentCard({ c, canReply, onReply, onReport, onDelete, signedIn }: { c: ArticleComment; canReply: boolean; onReply?: () => void; onReport: () => void; onDelete: () => void; signedIn: boolean }) {
  return (
    <article className={cn("flex gap-3.5 rounded-[22px] p-[clamp(14px,2vw,18px)]", c.status === "approved" ? "bg-bg" : "border-2 border-dashed border-line bg-surface")} aria-label={`Comment by ${c.author_name}`}>
      <span aria-hidden="true" className={cn("flex size-10 shrink-0 items-center justify-center rounded-full text-sm font-bold", toneFor(c.author_name))}>
        {initials(c.author_name)}
      </span>
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm">
          <strong>{c.author_name}</strong>
          {c.author_affiliation ? <span className="text-muted">· {c.author_affiliation}</span> : c.author_role === "reader" && <span className="text-muted">· Reader</span>}
          {c.author_role !== "reader" && (
            <Pill tone={c.author_role === "author" ? "lime" : "seafoam"} size="xs" title={ROLE_LABEL[c.author_role]}>
              {c.author_role === "author" ? "Author" : "Editor"}
            </Pill>
          )}
          <time dateTime={c.created_at} className="font-mono text-[11px] text-muted">
            {when(c.created_at)}
          </time>
        </p>
        <p className="mt-1.5 whitespace-pre-line text-[15px] leading-relaxed [overflow-wrap:anywhere]">{c.body}</p>
        {c.is_mine && c.status === "pending" && (
          <p className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted">
            <Pill tone="aqua" size="xs">
              Waiting for approval
            </Pill>
            Only you can see this until an editor approves it.
          </p>
        )}
        {c.is_mine && c.status === "rejected" && (
          <div className="mt-2 rounded-[14px] bg-pink/60 px-3 py-2 text-xs leading-relaxed">
            <strong>Not published.</strong> {c.moderation_note ?? "An editor didn’t approve this comment."} Only you can see this.
          </div>
        )}
        <div className="mt-1 flex flex-wrap gap-1">
          {canReply && (
            <button type="button" onClick={onReply} className="min-h-11 rounded-full px-3 text-xs font-bold text-teal-deep hover:bg-surface">
              Reply
            </button>
          )}
          {signedIn && !c.is_mine && c.status === "approved" && (
            <button
              type="button"
              onClick={onReport}
              disabled={c.reported_by_me}
              className="min-h-11 rounded-full px-3 text-xs font-semibold text-muted hover:bg-surface disabled:cursor-default disabled:hover:bg-transparent"
              aria-label={c.reported_by_me ? "Reported" : `Report comment by ${c.author_name}`}
            >
              {c.reported_by_me ? "Reported" : "Report"}
            </button>
          )}
          {c.is_mine && c.status === "pending" && (
            <button type="button" onClick={onDelete} className="min-h-11 rounded-full px-3 text-xs font-semibold text-muted hover:bg-bg">
              Delete
            </button>
          )}
        </div>
      </div>
    </article>
  );
}

function Composer({ articleId, slug, parentId, label, autoFocus, onDone, onCancel }: { articleId: string; slug: string; parentId?: string; label: string; autoFocus?: boolean; onDone: (msg: string) => void; onCancel?: () => void }) {
  const router = useRouter();
  const id = useId();
  const [body, setBody] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const tooLong = body.length > MAX;
  const submit = () =>
    start(async () => {
      setError(null);
      const r = await postCommentAction({ articleId, slug, parentId: parentId ?? null, body });
      if (!r.ok) return setError(r.error);
      setBody("");
      onDone(r.message);
      router.refresh();
    });
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <label htmlFor={id} className="block text-[13px] font-bold">
        {label}
      </label>
      <div className="mt-2 flex flex-wrap items-end gap-2.5 rounded-[24px] bg-bg p-2.5 pl-5 focus-within:outline focus-within:outline-2 focus-within:outline-teal-deep">
        <textarea
          id={id}
          rows={parentId ? 2 : 3}
          value={body}
          autoFocus={autoFocus}
          onChange={(e) => setBody(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && body.trim().length >= 2) submit();
          }}
          placeholder={parentId ? "Write a reply…" : "Share a question or insight about this paper…"}
          aria-invalid={error || tooLong ? true : undefined}
          aria-describedby={`${id}-hint`}
          className="min-h-12 min-w-[min(100%,220px)] flex-1 resize-y bg-transparent pt-2.5 text-[15px] leading-relaxed outline-none placeholder:text-muted"
        />
        <div className="flex gap-2">
          {onCancel && (
            <button type="button" onClick={onCancel} className="h-12 rounded-full px-4 text-sm font-bold hover:bg-line">
              Cancel
            </button>
          )}
          <button type="submit" disabled={pending || body.trim().length < 2 || tooLong} className="h-12 rounded-full bg-ink px-6 text-sm font-bold text-white disabled:opacity-50">
            {pending ? "Posting…" : parentId ? "Reply" : "Post"}
          </button>
        </div>
      </div>
      <p id={`${id}-hint`} className={cn("mt-1.5 px-1 text-xs", error || tooLong ? "text-[#a3123a]" : "text-muted")} role={error ? "alert" : undefined}>
        {error ?? (tooLong ? `Too long by ${body.length - MAX} characters.` : "Be respectful and on topic. Editors review every comment before it appears.")}
      </p>
    </form>
  );
}

function SignedOutComposer({ slug }: { slug: string }) {
  const { openAuth } = useAuthModal();
  return (
    <div>
      <p className="text-[13px] font-bold">Add a comment</p>
      <button
        type="button"
        onClick={() => openAuth("signin", `/articles/${slug}#discussion`)}
        className="mt-2 flex w-full items-center justify-between gap-3 rounded-[24px] bg-bg p-2.5 pl-5 text-left text-[15px] text-muted hover:bg-line/60"
      >
        Sign in to join the discussion
        <span className="inline-flex h-12 shrink-0 items-center rounded-full bg-ink px-6 text-sm font-bold text-white">Sign in</span>
      </button>
    </div>
  );
}

function ReportDialog({ target, slug, onClose, onDone }: { target: ArticleComment | null; slug: string; onClose: () => void; onDone: (n: { ok: boolean; text: string }) => void }) {
  const router = useRouter();
  const [reason, setReason] = useState("");
  const [pending, start] = useTransition();
  const titleId = useId();
  return (
    <Modal open={!!target} onClose={onClose} labelledBy={titleId} size="sm">
      <form
        className="p-7 sm:p-8"
        onSubmit={(e) => {
          e.preventDefault();
          if (!target) return;
          start(async () => {
            const r = await reportCommentAction({ commentId: target.id, slug, reason });
            onDone(r.ok ? { ok: true, text: r.message } : { ok: false, text: r.error });
            setReason("");
            onClose();
            router.refresh();
          });
        }}
      >
        <h2 id={titleId} className="pr-10 text-2xl font-extrabold tracking-[-0.03em]">
          Report this comment?
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-muted">An editor will review it. The author isn’t told who reported it.</p>
        <label htmlFor={`${titleId}-r`} className="mt-5 block text-[13px] font-bold">
          Reason <span className="font-normal text-muted">(optional)</span>
        </label>
        <textarea
          id={`${titleId}-r`}
          rows={3}
          maxLength={500}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="e.g. spam, abusive, off-topic"
          className="mt-2 w-full resize-y rounded-[16px] bg-bg px-4 py-3 text-sm outline-none focus:outline-2 focus:outline-teal-deep"
        />
        <div className="mt-5 flex flex-wrap justify-end gap-2.5">
          <button type="button" onClick={onClose} className="h-12 rounded-full bg-bg px-5 text-sm font-bold hover:bg-line">
            Cancel
          </button>
          <button type="submit" disabled={pending} className="h-12 rounded-full bg-ink px-5 text-sm font-bold text-white disabled:opacity-60">
            {pending ? "Sending…" : "Send report"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
