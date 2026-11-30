"use client";

import { useMemo, useState } from "react";
import { ConfirmDialog, Modal } from "@/components/ui/Modal";
import { cn } from "@/lib/cn";
import { setBoardMemberAction, setRoleAction } from "@/lib/editorial/actions";
import type { Person } from "@/lib/editorial/queries";
import type { AppRole } from "@/lib/supabase/types";
import { Feedback } from "./Feedback";
import { useAction } from "./useAction";

const ROLE_FILTERS = ["all", "reviewer", "editor", "admin", "author"] as const;
const GRANTABLE: { role: AppRole; label: string; help: string }[] = [
  { role: "reviewer", label: "Reviewer", help: "Can be assigned manuscripts to review" },
  { role: "editor", label: "Editor", help: "Runs the editorial desk" },
  { role: "admin", label: "Admin", help: "Editor + manages roles and site settings" },
];

export function UsersManager({ people, isAdmin, selfId }: { people: Person[]; isAdmin: boolean; selfId: string }) {
  const { run, pending, feedback } = useAction();
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<(typeof ROLE_FILTERS)[number]>("all");
  const [confirm, setConfirm] = useState<{ person: Person; role: AppRole; grant: boolean } | null>(null);
  const [board, setBoard] = useState<Person | null>(null);
  const list = useMemo(
    () =>
      people.filter(
        (p) =>
          (filter === "all" || p.roles.includes(filter as AppRole)) &&
          (!q || `${p.full_name} ${p.email ?? ""} ${p.affiliation ?? ""}`.toLowerCase().includes(q.toLowerCase())),
      ),
    [people, q, filter],
  );

  return (
    <section className="flex flex-col gap-4 rounded-[32px] bg-surface p-5 sm:p-7">
      {!isAdmin && <p className="rounded-2xl bg-aqua px-4 py-3 text-[13px] font-semibold text-teal-deep">Only admins can change roles. You can view everyone here.</p>}
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor="user-q" className="sr-only">
          Search people
        </label>
        <input
          id="user-q"
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search name, email or institution"
          className="h-11 min-w-0 flex-[1_1_240px] rounded-full bg-bg px-5 text-sm focus:outline-none focus-visible:outline-2 focus-visible:outline-teal-deep"
        />
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter by role">
          {ROLE_FILTERS.map((f) => (
            <button
              key={f}
              type="button"
              aria-pressed={filter === f}
              onClick={() => setFilter(f)}
              className={cn("h-10 rounded-full px-3.5 text-[13px] font-bold capitalize", filter === f ? "bg-ink text-white" : "bg-bg hover:bg-line")}
            >
              {f === "all" ? `All (${people.length})` : f}
            </button>
          ))}
        </div>
      </div>
      <Feedback feedback={feedback} />
      <ul className="flex flex-col gap-2">
        {list.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center gap-3 rounded-[20px] bg-bg px-4 py-3">
            <span className="min-w-0 flex-[1_1_240px]">
              <span className="block font-bold">
                {p.full_name}
                {p.id === selfId && <span className="font-normal text-muted"> (you)</span>}
              </span>
              <span className="block truncate text-xs text-muted">{[p.email, p.affiliation].filter(Boolean).join(" · ")}</span>
            </span>
            <span className="flex flex-wrap gap-1.5">
              {p.roles.includes("author") && <span className="rounded-full bg-surface px-2.5 py-1 text-xs font-bold">Author</span>}
              {(isAdmin || p.board_title) && (
                <button
                  type="button"
                  disabled={!isAdmin || pending}
                  onClick={() => setBoard(p)}
                  aria-label={`Editorial board seat for ${p.full_name}${p.board_title ? `: ${p.board_title}` : ""}`}
                  className={cn("min-h-9 rounded-full px-3 text-xs font-bold disabled:cursor-default", p.board_title ? "bg-aqua text-teal-deep" : "border border-dashed border-[#9FB0AA] text-muted hover:bg-surface")}
                >
                  {p.board_title ? `Board: ${p.board_title}` : "+ Board"}
                </button>
              )}
              {GRANTABLE.map((g) => {
                const has = p.roles.includes(g.role);
                return (
                  <button
                    key={g.role}
                    type="button"
                    disabled={!isAdmin || pending}
                    aria-pressed={has}
                    title={isAdmin ? `${has ? "Remove" : "Grant"} ${g.label.toLowerCase()} — ${g.help}` : g.help}
                    onClick={() => setConfirm({ person: p, role: g.role, grant: !has })}
                    className={cn(
                      "min-h-9 rounded-full px-3 text-xs font-bold transition-colors disabled:cursor-default",
                      has ? (g.role === "reviewer" ? "bg-seafoam" : "bg-lime") : "border border-dashed border-[#9FB0AA] text-muted hover:bg-surface",
                    )}
                  >
                    {has ? g.label : `+ ${g.label}`}
                    <span className="sr-only"> for {p.full_name}</span>
                  </button>
                );
              })}
            </span>
          </li>
        ))}
        {list.length === 0 && <li className="rounded-[20px] bg-bg p-5 text-sm text-muted">No one matches.</li>}
      </ul>
      <BoardDialog
        person={board}
        pending={pending}
        onClose={() => setBoard(null)}
        onSave={(title, rank) => board && run(() => setBoardMemberAction({ userId: board.id, title, rank }), () => setBoard(null))}
      />
      <ConfirmDialog
        open={!!confirm}
        onClose={() => setConfirm(null)}
        onConfirm={() => confirm && run(() => setRoleAction(confirm.person.id, confirm.role, confirm.grant))}
        title={confirm ? `${confirm.grant ? "Grant" : "Remove"} ${confirm.role}?` : ""}
        body={confirm ? `${confirm.person.full_name} will ${confirm.grant ? "get" : "lose"} the ${confirm.role} role.` : ""}
        confirmLabel={confirm?.grant ? "Grant" : "Remove"}
        tone={confirm && !confirm.grant ? "danger" : "ink"}
      />
    </section>
  );
}

function BoardDialog({ person, pending, onClose, onSave }: { person: Person | null; pending: boolean; onClose: () => void; onSave: (title: string, rank: number) => void }) {
  return (
    <Modal open={!!person} onClose={onClose} labelledBy="board-title" size="sm">
      {person && (
        <form
          key={person.id}
          className="flex flex-col gap-4 p-7 sm:p-8"
          onSubmit={(e) => {
            e.preventDefault();
            const fd = new FormData(e.currentTarget);
            onSave(String(fd.get("title") ?? ""), Number(fd.get("rank") ?? 100));
          }}
        >
          <h2 id="board-title" className="pr-10 text-2xl font-extrabold tracking-[-0.03em]">Editorial board</h2>
          <p className="text-sm text-muted">{person.full_name} appears on the public editorial board page with this title (their name, affiliation, ORCID and bio). Leave the title empty to remove them.</p>
          <label className="text-[13px] font-bold" htmlFor="board-t">Title on the board</label>
          <input id="board-t" name="title" defaultValue={person.board_title ?? ""} maxLength={80} placeholder="e.g. Editor-in-Chief, Associate Editor (Life Sciences)" className="h-12 rounded-[16px] bg-bg px-4 text-sm outline-none focus:outline-2 focus:outline-teal-deep" />
          <label className="text-[13px] font-bold" htmlFor="board-r">Order (1 = first)</label>
          <input id="board-r" name="rank" type="number" min={1} max={999} defaultValue={person.board_rank ?? 100} className="h-12 w-32 rounded-[16px] bg-bg px-4 text-sm outline-none focus:outline-2 focus:outline-teal-deep" />
          <div className="flex flex-wrap justify-end gap-2.5">
            <button type="button" onClick={onClose} className="h-12 rounded-full bg-bg px-5 text-sm font-bold hover:bg-line">Cancel</button>
            <button type="submit" disabled={pending} className="h-12 rounded-full bg-ink px-5 text-sm font-bold text-white disabled:opacity-60">Save</button>
          </div>
        </form>
      )}
    </Modal>
  );
}
