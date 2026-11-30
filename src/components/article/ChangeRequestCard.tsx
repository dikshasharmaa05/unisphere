"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { AuthTrigger } from "@/components/auth/AuthModal";
import { Modal } from "@/components/ui/Modal";
import { Pill } from "@/components/ui/Pill";
import { cancelChangeRequestAction, requestChangeAction } from "@/lib/changes/actions";
import { cn } from "@/lib/cn";

export type OwnRequest = { id: string; type: "correction" | "withdrawal"; status: "pending" | "approved" | "rejected" | "completed"; created_at: string; decision_note: string | null } | null;

const when = (d: string) => new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
const STATUS: Record<NonNullable<OwnRequest>["status"], { label: string; tone: "aqua" | "lime" | "pink" | "seafoam" }> = {
  pending: { label: "Waiting for the editors", tone: "aqua" },
  approved: { label: "Approved — correction in progress", tone: "lime" },
  completed: { label: "Done", tone: "seafoam" },
  rejected: { label: "Declined", tone: "pink" },
};

/** "Are you an author of this paper?" — request a correction or withdrawal (authors only). */
export function ChangeRequestCard({ articleId, slug, signedIn, isAuthor, request }: { articleId: string; slug: string; signedIn: boolean; isAuthor: boolean; request: OwnRequest }) {
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const openRequest = request && (request.status === "pending" || request.status === "approved");

  return (
    <div className="rounded-[28px] bg-seafoam p-5 text-[13px] leading-relaxed text-[#2A3B37]">
      <p className="font-extrabold text-ink">Are you an author of this paper?</p>
      <p className="mt-1">Published papers can’t be edited directly. Ask the editors for a correction or a withdrawal — every change is published as a new version.</p>

      {notice && (
        <p role="status" className="mt-2 rounded-[14px] bg-surface/70 px-3 py-2">
          {notice}
        </p>
      )}

      {request && isAuthor && (
        <div className="mt-3 rounded-[16px] bg-surface/70 p-3">
          <p className="flex flex-wrap items-center gap-1.5">
            <span className="font-bold text-ink">Your {request.type} request</span>
            <span className="text-muted">· {when(request.created_at)}</span>
          </p>
          <Pill tone={STATUS[request.status].tone} size="xs" className="mt-1.5">
            {STATUS[request.status].label}
          </Pill>
          {request.decision_note && <p className="mt-1.5 [overflow-wrap:anywhere]">Editor’s note: “{request.decision_note}”</p>}
          {request.status === "pending" && (
            <button
              type="button"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const r = await cancelChangeRequestAction(request.id);
                  setNotice(r.ok ? r.message : r.error);
                  router.refresh();
                })
              }
              className="mt-1 min-h-11 font-bold text-teal-deep underline underline-offset-2 disabled:opacity-60"
            >
              Cancel request
            </button>
          )}
        </div>
      )}

      {!signedIn ? (
        <AuthTrigger mode="signin" next={`/articles/${slug}`} className="mt-2 inline-flex min-h-11 items-center font-bold text-teal-deep underline underline-offset-2">
          Sign in to request a change
        </AuthTrigger>
      ) : !isAuthor ? (
        <p className="mt-2 text-xs">
          Only the paper’s authors can send requests. Sign in with the account you submitted from, or ask the corresponding author.{" "}
          <Link href="/about" className="font-bold text-teal-deep underline underline-offset-2">
            Contact the journal
          </Link>
        </p>
      ) : openRequest ? null : (
        <button type="button" onClick={() => setOpen(true)} className="mt-2 inline-flex min-h-11 items-center font-bold text-teal-deep underline underline-offset-2">
          Request a change
        </button>
      )}

      {isAuthor && (
        <RequestDialog
          open={open}
          articleId={articleId}
          onClose={() => setOpen(false)}
          onDone={(m) => {
            setOpen(false);
            setNotice(m);
            router.refresh();
          }}
        />
      )}
    </div>
  );
}

function RequestDialog({ open, articleId, onClose, onDone }: { open: boolean; articleId: string; onClose: () => void; onDone: (msg: string) => void }) {
  const id = useId();
  const [type, setType] = useState<"correction" | "withdrawal">("correction");
  const [reason, setReason] = useState("");
  const [proposed, setProposed] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <Modal open={open} onClose={onClose} labelledBy={id} size="md">
      <form
        className="flex flex-col gap-4 p-7 sm:p-8"
        data-lenis-prevent=""
        onSubmit={(e) => {
          e.preventDefault();
          setError(null);
          start(async () => {
            const r = await requestChangeAction({ articleId, type, reason, proposed });
            if (!r.ok) return setError(r.error);
            setReason("");
            setProposed("");
            onDone(r.message);
          });
        }}
      >
        <h2 id={id} className="pr-10 text-2xl font-extrabold tracking-[-0.03em]">
          Request a change
        </h2>
        <fieldset>
          <legend className="text-[13px] font-bold">What do you need?</legend>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            {(
              [
                ["correction", "Correction", "Fix an error — a typo, a figure, a value, an affiliation. Published as a new version."],
                ["withdrawal", "Withdrawal", "Retract the paper. It stays on record with a withdrawal notice."],
              ] as const
            ).map(([value, label, help]) => (
              <label key={value} className={cn("flex min-h-11 cursor-pointer gap-3 rounded-[18px] border-2 p-3.5 text-sm", type === value ? "border-ink bg-bg" : "border-line")}>
                <input type="radio" name="type" value={value} checked={type === value} onChange={() => setType(value)} className="mt-1 size-4 shrink-0 accent-teal-deep" />
                <span>
                  <span className="block font-bold">{label}</span>
                  <span className="mt-0.5 block text-xs leading-relaxed text-muted">{help}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        <div>
          <label htmlFor={`${id}-reason`} className="text-[13px] font-bold">
            Reason
          </label>
          <textarea
            id={`${id}-reason`}
            rows={3}
            maxLength={5000}
            required
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={type === "correction" ? "e.g. Table 2 reports weeks where it should say days." : "e.g. We found an error in the analysis that changes the conclusions."}
            className="mt-2 w-full resize-y rounded-[16px] bg-bg px-4 py-3 text-sm outline-none focus:outline-2 focus:outline-teal-deep"
          />
        </div>
        {type === "correction" ? (
          <div>
            <label htmlFor={`${id}-proposed`} className="text-[13px] font-bold">
              Proposed changes
            </label>
            <textarea
              id={`${id}-proposed`}
              rows={5}
              maxLength={20000}
              value={proposed}
              onChange={(e) => setProposed(e.target.value)}
              placeholder={"Say exactly what should change and where, e.g.\nSection 3, paragraph 2: “4 days” → “4 weeks”."}
              className="mt-2 w-full resize-y rounded-[16px] bg-bg px-4 py-3 text-sm outline-none focus:outline-2 focus:outline-teal-deep"
            />
          </div>
        ) : (
          <p className="rounded-[16px] bg-pink/70 p-3.5 text-xs leading-relaxed">
            If approved, the paper is marked <strong>withdrawn</strong> for everyone. Its record (title, abstract, citation, DOI) stays online with the editors’ notice, as required for scholarly records. This can’t be reversed by you.
          </p>
        )}
        {error && (
          <p role="alert" className="rounded-[14px] bg-pink px-4 py-3 text-sm">
            {error}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2.5">
          <button type="button" onClick={onClose} className="h-12 rounded-full bg-bg px-5 text-sm font-bold hover:bg-line">
            Cancel
          </button>
          <button type="submit" disabled={pending} className="h-12 rounded-full bg-ink px-6 text-sm font-bold text-white disabled:opacity-60">
            {pending ? "Sending…" : "Send request"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
