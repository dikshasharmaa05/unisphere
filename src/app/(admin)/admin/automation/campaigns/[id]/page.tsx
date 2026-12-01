import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CampaignEditor, type CampaignDraft } from "@/components/admin/CampaignEditor";
import { AdminHeader } from "@/components/admin/Feedback";
import { requireRole, ROLE_GROUPS } from "@/lib/auth/session";
import { siteUrl } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Campaign" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireRole(ROLE_GROUPS.admin, `/admin/automation/campaigns/${id}`);
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const supabase = await createClient();
  const { data } = await supabase.from("campaigns").select("id, name, subject, preheader, body, cta_label, cta_url, audience, status, scheduled_at").eq("id", id).maybeSingle();
  if (!data) notFound();
  return (
    <div className="flex flex-col gap-5">
      <Link href="/admin/automation" className="inline-flex min-h-11 w-max items-center text-sm font-bold text-teal-deep">← Automation</Link>
      <AdminHeader title={data.name} />
      <CampaignEditor c={data as CampaignDraft} siteUrl={siteUrl()} />
    </div>
  );
}
