import type { Metadata } from "next";
import { CrossrefTable } from "@/components/admin/CrossrefTable";
import { AdminHeader } from "@/components/admin/Feedback";
import { journal } from "@/config/journal";
import { requireRole, ROLE_GROUPS } from "@/lib/auth/session";
import { cn } from "@/lib/cn";
import { isPlaceholder } from "@/lib/crossref/deposit";
import { getCrossrefRows, getRecentBatches } from "@/lib/crossref/queries";

export const metadata: Metadata = { title: "DOIs & Crossref" };
const when = (d: string) => new Date(d).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

export default async function Page() {
  await requireRole(ROLE_GROUPS.admin, "/admin/crossref");
  const [rows, batches] = await Promise.all([getCrossrefRows(), getRecentBatches()]);
  const checks: [string, string, boolean][] = [
    ["DOI prefix", journal.doiPrefix, !isPlaceholder(journal.doiPrefix)],
    ["ISSN", journal.issn, !isPlaceholder(journal.issn)],
    ["Depositor", `${journal.crossref.depositorName} · ${journal.crossref.depositorEmail}`, !isPlaceholder(journal.crossref.depositorName) && !isPlaceholder(journal.crossref.depositorEmail)],
    ["Registrant", journal.crossref.registrant, !isPlaceholder(journal.crossref.registrant)],
    ["DOI pattern", `${journal.doiPrefix}/${journal.crossref.doiSuffix}`, !isPlaceholder(journal.doiPrefix)],
  ];
  const ready = checks.every((c) => c[2]);
  const counts = { total: rows.length, noDoi: rows.filter((r) => !r.doi).length, pending: rows.filter((r) => r.doi && !r.doi_deposited_at).length };
  return (
    <div className="flex flex-col gap-5">
      <AdminHeader title="DOIs & Crossref" />
      <p className="max-w-2xl text-sm leading-relaxed text-muted">
        Give published papers DOIs, download the Crossref deposit file (schema 5.3.1) and upload it in Crossref’s admin tool. Once Crossref confirms, mark the papers as registered. Re-deposit after a correction to update the metadata.
      </p>
      <section aria-labelledby="cfg" className={cn("rounded-[24px] p-5", ready ? "bg-seafoam" : "bg-lime")}>
        <h2 id="cfg" className="text-sm font-extrabold">{ready ? "Ready to deposit" : "Before your first real deposit"}</h2>
        {!ready && <p className="mt-1 text-xs text-ink-soft">Replace the placeholders in <span className="font-mono">src/config/journal.ts</span> once the journal is a Crossref member. You can download files now to check them.</p>}
        <dl className="mt-3 grid grid-cols-[auto_1fr_auto] gap-x-4 gap-y-1.5 text-[13px]">
          {checks.map(([k, v, ok]) => (
            <div key={k} className="contents">
              <dt className="text-muted">{k}</dt>
              <dd className="min-w-0 truncate font-mono text-xs">{v}</dd>
              <dd className={ok ? "text-teal-deep" : "text-[#a3123a]"}>{ok ? "✓" : "placeholder"}</dd>
            </div>
          ))}
        </dl>
      </section>
      <p className="text-sm">
        <strong>{counts.total}</strong> published · <strong>{counts.noDoi}</strong> without DOI · <strong>{counts.pending}</strong> not yet registered
      </p>
      {rows.length ? <CrossrefTable rows={rows} canAssign={!isPlaceholder(journal.doiPrefix)} /> : <p className="rounded-[24px] bg-surface p-8 text-center text-sm text-muted">No published papers yet.</p>}
      {batches.length > 0 && (
        <section aria-labelledby="batches" className="rounded-[24px] bg-surface p-5">
          <h2 id="batches" className="text-sm font-extrabold">Recent deposit files</h2>
          <ul className="mt-2 flex flex-col gap-1 text-xs">
            {batches.map((b) => (
              <li key={b.id} className="flex flex-wrap gap-x-3 text-muted">
                <span className="font-mono text-ink">{b.batch_id}</span>
                <span>{when(b.created_at)}</span>
                <span>{b.article_ids.length} paper{b.article_ids.length === 1 ? "" : "s"}</span>
                {b.creator?.full_name && <span>by {b.creator.full_name}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
