"use client";

import Link from "next/link";
import { useState } from "react";
import { Pill } from "@/components/ui/Pill";
import { assignDoisAction, markDepositedAction } from "@/lib/crossref/actions";
import type { CrossrefRow } from "@/lib/crossref/queries";
import { Feedback } from "./Feedback";
import { useAction } from "./useAction";

const when = (d: string) => new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

export function CrossrefTable({ rows, canAssign }: { rows: CrossrefRow[]; canAssign: boolean }) {
  const { run, pending, feedback } = useAction();
  const [sel, setSel] = useState<Set<string>>(new Set());
  const toggle = (id: string) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const chosen = rows.filter((r) => sel.has(r.id));
  const withDoi = chosen.filter((r) => r.doi);
  const withoutDoi = chosen.filter((r) => !r.doi);
  const selectWhere = (f: (r: CrossrefRow) => boolean) => setSel(new Set(rows.filter(f).map((r) => r.id)));

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted">Select:</span>
        <button type="button" onClick={() => selectWhere((r) => !!r.doi && !r.doi_deposited_at)} className="min-h-11 rounded-full bg-surface px-4 font-bold hover:bg-line">Not yet registered</button>
        <button type="button" onClick={() => selectWhere((r) => !r.doi)} className="min-h-11 rounded-full bg-surface px-4 font-bold hover:bg-line">Without DOI</button>
        <button type="button" onClick={() => selectWhere(() => true)} className="min-h-11 rounded-full bg-surface px-4 font-bold hover:bg-line">All</button>
        <button type="button" onClick={() => setSel(new Set())} className="min-h-11 rounded-full px-3 font-bold text-teal-deep">Clear</button>
        <span className="ml-auto text-xs text-muted" aria-live="polite">{chosen.length} selected</span>
      </div>

      <div className="flex flex-wrap gap-2 rounded-[20px] bg-surface p-3">
        <form method="post" action="/admin/crossref/export" className="contents">
          {withDoi.map((r) => <input key={r.id} type="hidden" name="id" value={r.id} />)}
          <button type="submit" disabled={!withDoi.length} className="min-h-11 rounded-full bg-ink px-5 text-sm font-bold text-white disabled:opacity-50">
            Download Crossref XML ({withDoi.length})
          </button>
        </form>
        <button type="button" disabled={!withoutDoi.length || !canAssign || pending} onClick={() => run(() => assignDoisAction(withoutDoi.map((r) => r.id)))} className="min-h-11 rounded-full bg-bg px-5 text-sm font-bold hover:bg-line disabled:opacity-50" title={canAssign ? undefined : "Set the DOI prefix first"}>
          Assign DOIs ({withoutDoi.length})
        </button>
        <button type="button" disabled={!withDoi.length || pending} onClick={() => run(() => markDepositedAction({ ids: withDoi.map((r) => r.id), deposited: true }))} className="min-h-11 rounded-full bg-bg px-5 text-sm font-bold hover:bg-line disabled:opacity-50">
          Mark registered
        </button>
        <button type="button" disabled={!withDoi.length || pending} onClick={() => run(() => markDepositedAction({ ids: withDoi.map((r) => r.id), deposited: false }))} className="min-h-11 rounded-full px-4 text-sm font-bold text-muted hover:bg-bg disabled:opacity-50">
          Mark not registered
        </button>
      </div>
      <Feedback feedback={feedback} />

      <ul className="flex flex-col gap-2" aria-label="Published papers">
        {rows.map((r) => (
          <li key={r.id}>
            <label className="flex min-w-0 cursor-pointer flex-wrap items-center gap-x-3 gap-y-1.5 rounded-[18px] bg-surface px-4 py-3">
              <input type="checkbox" checked={sel.has(r.id)} onChange={() => toggle(r.id)} className="size-[18px] shrink-0 accent-teal-deep" aria-label={`Select paper ${r.paper_no}`} />
              <span className="font-mono text-xs text-muted">No. {r.paper_no}</span>
              <span className="min-w-0 flex-[1_1_240px]">
                <Link href={`/articles/${r.slug}`} target="_blank" className="block truncate text-sm font-bold hover:underline">{r.title}</Link>
                <span className="block truncate font-mono text-[11px] text-muted">{r.doi ?? "No DOI"} · {r.issue ? `Vol. ${r.issue.volume} · Issue ${r.issue.number}` : `Online ${when(r.published_at)}`}</span>
              </span>
              {r.withdrawn && <Pill tone="pink" size="xs">Withdrawn</Pill>}
              {!r.doi ? <Pill tone="bg" size="xs">No DOI</Pill> : r.doi_deposited_at ? <Pill tone="seafoam" size="xs">Registered {when(r.doi_deposited_at)}</Pill> : <Pill tone="lime" size="xs">Not registered</Pill>}
            </label>
          </li>
        ))}
      </ul>
    </div>
  );
}
