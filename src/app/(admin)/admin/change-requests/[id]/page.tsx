import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CorrectionEditor, RequestBody, TypePill } from "@/components/admin/ChangeRequests";
import { AdminHeader } from "@/components/admin/Feedback";
import { FullTextPanel } from "@/components/admin/PublishingTools";
import { requireRole, ROLE_GROUPS } from "@/lib/auth/session";
import { getChangeItem, getCorrectionDraft } from "@/lib/changes/queries";

export const metadata: Metadata = { title: "Correction" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireRole(ROLE_GROUPS.admin, `/admin/change-requests/${id}`);
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const item = await getChangeItem(id);
  if (!item) notFound();
  const draft = item.status === "approved" && item.draft_version_id ? await getCorrectionDraft(item.draft_version_id) : null;

  return (
    <div className="flex flex-col gap-5">
      <Link href="/admin/change-requests?tab=in_progress" className="inline-flex min-h-11 w-max items-center text-sm font-bold text-teal-deep">
        ← Change requests
      </Link>
      <AdminHeader title={`Paper ${item.paper_no}: correction`} />
      <section aria-label="Request" className="flex min-w-0 flex-col gap-3 rounded-[24px] bg-surface p-5">
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
          <TypePill type={item.type} />
          <Link href={`/articles/${item.article_slug}`} target="_blank" className="max-w-full truncate font-bold text-teal-deep underline underline-offset-2">
            {item.article_title}
          </Link>
          <span className="font-mono">public: v{item.current_version}</span>
        </div>
        <p className="text-sm [overflow-wrap:anywhere]">
          Requested by <strong>{item.requester_name}</strong>
          <span className="text-muted">{item.requester_email ? ` · ${item.requester_email}` : ""}</span>
        </p>
        <RequestBody c={item} />
      </section>
      {draft ? (
        <>
          <CorrectionEditor item={item} draft={draft} />
          <FullTextPanel versionId={draft.id} initial={{ html: draft.html, references: draft.references }} status={`Draft v${draft.version} · not public yet`} />
        </>
      ) : (
        <p className="rounded-[24px] bg-surface p-6 text-sm text-muted">
          {item.status === "pending" ? "Approve the request first to open a correction draft." : "This request has no open correction draft."}{" "}
          <Link href="/admin/change-requests" className="font-bold text-teal-deep underline underline-offset-2">
            Back to change requests
          </Link>
        </p>
      )}
    </div>
  );
}
