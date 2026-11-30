import type { Metadata } from "next";
import Link from "next/link";
import { EmailLog, type EmailRow } from "@/components/admin/EmailLog";
import { AdminHeader } from "@/components/admin/Feedback";
import { requireRole, ROLE_GROUPS } from "@/lib/auth/session";
import { cn } from "@/lib/cn";
import { emailConfig } from "@/lib/email/send";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Email log" };

const FILTERS = [
  { key: "all", label: "All" },
  { key: "failed", label: "Failed" },
  { key: "logged", label: "Not sent" },
  { key: "sent", label: "Sent" },
  { key: "skipped", label: "Skipped" },
] as const;

export default async function Page({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  await requireRole(ROLE_GROUPS.admin, "/admin/emails");
  const { status } = await searchParams;
  const filter = FILTERS.find((f) => f.key === status)?.key ?? "all";
  const supabase = await createClient();
  let q = supabase.from("email_outbox").select("id, created_at, to_email, template, subject, status, error, sent_at, body_html").order("created_at", { ascending: false }).limit(100);
  if (filter !== "all") q = q.eq("status", filter);
  const { data } = await q;
  const cfg = emailConfig();
  return (
    <div className="flex flex-col gap-5">
      <AdminHeader title="Email log" />
      <div className={cn("rounded-[24px] p-5 text-sm leading-relaxed", cfg ? "bg-seafoam" : "bg-lime")}>
        {cfg ? (
          <p>
            <strong>Sending is on</strong> — emails go out through Resend from <span className="font-mono text-xs">{cfg.from}</span>
            {cfg.replyTo ? <> (replies to {cfg.replyTo})</> : null}.
          </p>
        ) : (
          <p>
            <strong>Sending isn’t set up yet.</strong> Every notification is recorded here (preview it to see exactly what would be sent). Add <span className="font-mono text-xs">RESEND_API_KEY</span> and{" "}
            <span className="font-mono text-xs">EMAIL_FROM</span> to the deployment to start delivering — see <span className="font-mono text-xs">docs/EMAIL.md</span>.
          </p>
        )}
      </div>
      <nav aria-label="Filter by status">
        <ul className="flex flex-wrap gap-2">
          {FILTERS.map((f) => (
            <li key={f.key}>
              <Link href={f.key === "all" ? "/admin/emails" : `/admin/emails?status=${f.key}`} aria-current={filter === f.key ? "page" : undefined} className={cn("inline-flex min-h-11 items-center rounded-full px-4 text-sm font-bold", filter === f.key ? "bg-ink text-white" : "bg-surface hover:bg-line")}>
                {f.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      {data?.length ? <EmailLog rows={data as EmailRow[]} canSend={!!cfg} /> : <p className="rounded-[24px] bg-surface p-8 text-center text-sm text-muted">No emails{filter !== "all" ? " with this status" : " yet"}.</p>}
      <p className="text-xs text-muted">Showing the latest 100.</p>
    </div>
  );
}
