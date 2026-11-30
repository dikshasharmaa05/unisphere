import type { Metadata } from "next";
import Link from "next/link";
import { AdminHeader } from "@/components/admin/Feedback";
import { ModerationQueue } from "@/components/admin/ModerationQueue";
import { requireRole, ROLE_GROUPS } from "@/lib/auth/session";
import { cn } from "@/lib/cn";
import { getModerationCounts, getModerationQueue, QUEUE_PAGE, type QueueFilter } from "@/lib/comments/queries";

export const metadata: Metadata = { title: "Comment moderation" };

const TABS: { key: QueueFilter; label: string; empty: string }[] = [
  { key: "pending", label: "Waiting", empty: "Nothing to review — new comments appear here before they’re public." },
  { key: "reported", label: "Reported", empty: "No reported comments." },
  { key: "approved", label: "Published", empty: "No published comments yet." },
  { key: "rejected", label: "Rejected", empty: "No rejected comments." },
];

type Props = { searchParams: Promise<{ tab?: string; page?: string }> };

export default async function Page({ searchParams }: Props) {
  await requireRole(ROLE_GROUPS.admin, "/admin/comments");
  const sp = await searchParams;
  const tab = TABS.find((t) => t.key === sp.tab) ?? TABS[0]!;
  const page = Math.max(1, Math.min(10000, Number.parseInt(sp.page ?? "1", 10) || 1));
  const [{ items, total }, counts] = await Promise.all([getModerationQueue(tab.key, page), getModerationCounts()]);
  const pages = Math.max(1, Math.ceil(total / QUEUE_PAGE));
  const href = (t: QueueFilter, p = 1) => `/admin/comments?tab=${t}${p > 1 ? `&page=${p}` : ""}`;

  return (
    <div className="flex flex-col gap-5">
      <AdminHeader title="Comment moderation" />
      <p className="max-w-2xl text-sm leading-relaxed text-muted">
        Reader comments stay hidden until approved. Reported comments are published ones that readers flagged — keep them or remove them. Your note is shown only to the commenter.
      </p>
      <nav aria-label="Comment status">
        <ul className="flex flex-wrap gap-2">
          {TABS.map((t) => {
            const n = t.key === "pending" ? counts.pending : t.key === "reported" ? counts.reported : null;
            const active = t.key === tab.key;
            return (
              <li key={t.key}>
                <Link
                  href={href(t.key)}
                  aria-current={active ? "page" : undefined}
                  className={cn("inline-flex min-h-11 items-center gap-2 rounded-full px-4 text-sm font-bold", active ? "bg-ink text-white" : "bg-surface hover:bg-line")}
                >
                  {t.label}
                  {n !== null && n > 0 && <span className={cn("rounded-full px-2 py-0.5 font-mono text-[11px]", active ? "bg-lime text-ink" : "bg-pink")}>{n}</span>}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
      {items.length === 0 ? (
        <p className="rounded-[24px] bg-surface p-8 text-center text-sm text-muted">{tab.empty}</p>
      ) : (
        <ModerationQueue key={`${tab.key}-${page}`} items={items} filter={tab.key} />
      )}
      {pages > 1 && (
        <nav aria-label="Pagination" className="flex items-center justify-center gap-2 text-sm">
          {page > 1 && (
            <Link href={href(tab.key, page - 1)} className="inline-flex min-h-11 items-center rounded-full bg-surface px-4 font-bold">
              Previous
            </Link>
          )}
          <span className="text-muted">
            Page {page} of {pages}
          </span>
          {page < pages && (
            <Link href={href(tab.key, page + 1)} className="inline-flex min-h-11 items-center rounded-full bg-surface px-4 font-bold">
              Next
            </Link>
          )}
        </nav>
      )}
    </div>
  );
}
