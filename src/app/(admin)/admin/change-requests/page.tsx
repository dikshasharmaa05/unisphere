import type { Metadata } from "next";
import Link from "next/link";
import { ChangeQueue } from "@/components/admin/ChangeRequests";
import { AdminHeader } from "@/components/admin/Feedback";
import { requireRole, ROLE_GROUPS } from "@/lib/auth/session";
import { CHANGE_PAGE, getChangeCounts, getChangeQueue, type ChangeFilter } from "@/lib/changes/queries";
import { cn } from "@/lib/cn";

export const metadata: Metadata = { title: "Change requests" };

const TABS: { key: ChangeFilter; label: string; empty: string }[] = [
  { key: "pending", label: "New", empty: "No new requests. Authors ask for corrections or withdrawals from the article page." },
  { key: "in_progress", label: "Corrections in progress", empty: "No corrections being edited." },
  { key: "completed", label: "Completed", empty: "Nothing completed yet." },
  { key: "rejected", label: "Declined", empty: "No declined requests." },
];

type Props = { searchParams: Promise<{ tab?: string; page?: string }> };

export default async function Page({ searchParams }: Props) {
  await requireRole(ROLE_GROUPS.admin, "/admin/change-requests");
  const sp = await searchParams;
  const tab = TABS.find((t) => t.key === sp.tab) ?? TABS[0]!;
  const page = Math.max(1, Math.min(10000, Number.parseInt(sp.page ?? "1", 10) || 1));
  const [{ items, total }, counts] = await Promise.all([getChangeQueue(tab.key, page), getChangeCounts()]);
  const pages = Math.max(1, Math.ceil(total / CHANGE_PAGE));
  const href = (t: ChangeFilter, p = 1) => `/admin/change-requests?tab=${t}${p > 1 ? `&page=${p}` : ""}`;
  return (
    <div className="flex flex-col gap-5">
      <AdminHeader title="Change requests" />
      <p className="max-w-2xl text-sm leading-relaxed text-muted">
        Published papers are never edited in place. Approving a correction opens a draft of a new version; publishing it makes it the public version and keeps the old one in the history. Approving a withdrawal marks the paper withdrawn, with your notice.
      </p>
      <nav aria-label="Request status">
        <ul className="flex flex-wrap gap-2">
          {TABS.map((t) => {
            const n = t.key === "pending" ? counts.pending : t.key === "in_progress" ? counts.in_progress : null;
            const active = t.key === tab.key;
            return (
              <li key={t.key}>
                <Link href={href(t.key)} aria-current={active ? "page" : undefined} className={cn("inline-flex min-h-11 items-center gap-2 rounded-full px-4 text-sm font-bold", active ? "bg-ink text-white" : "bg-surface hover:bg-line")}>
                  {t.label}
                  {n !== null && n > 0 && <span className={cn("rounded-full px-2 py-0.5 font-mono text-[11px]", active ? "bg-lime text-ink" : "bg-lime")}>{n}</span>}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
      {items.length === 0 ? <p className="rounded-[24px] bg-surface p-8 text-center text-sm text-muted">{tab.empty}</p> : <ChangeQueue key={`${tab.key}-${page}`} items={items} filter={tab.key} />}
      {pages > 1 && (
        <nav aria-label="Pagination" className="flex items-center justify-center gap-2 text-sm">
          {page > 1 && <Link href={href(tab.key, page - 1)} className="inline-flex min-h-11 items-center rounded-full bg-surface px-4 font-bold">Previous</Link>}
          <span className="text-muted">Page {page} of {pages}</span>
          {page < pages && <Link href={href(tab.key, page + 1)} className="inline-flex min-h-11 items-center rounded-full bg-surface px-4 font-bold">Next</Link>}
        </nav>
      )}
    </div>
  );
}
