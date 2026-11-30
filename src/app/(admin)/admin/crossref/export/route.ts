import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getViewer, hasAnyRole, ROLE_GROUPS } from "@/lib/auth/session";
import { buildDeposit } from "@/lib/crossref/deposit";
import { getDepositArticles } from "@/lib/crossref/queries";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

/** POST (form) → Crossref deposit XML download for the selected papers; records the batch. */
export async function POST(req: NextRequest) {
  if (!hasAnyRole(await getViewer(), ROLE_GROUPS.admin)) return new NextResponse("Forbidden", { status: 403 });
  const form = await req.formData();
  const parsed = z.array(z.uuid()).min(1).max(1000).safeParse(form.getAll("id"));
  if (!parsed.success) return new NextResponse("Select at least one paper with a DOI.", { status: 400 });
  const articles = await getDepositArticles(parsed.data);
  if (!articles.length) return new NextResponse("None of the selected papers has a DOI yet.", { status: 400 });
  const now = new Date();
  const batchId = `unisphere-${now.toISOString().replace(/[-:TZ.]/g, "").slice(0, 14)}-${Math.random().toString(36).slice(2, 7)}`;
  const xml = buildDeposit(articles, { batchId, now });
  const supabase = await createClient();
  await supabase.from("crossref_batches").insert({ batch_id: batchId, article_ids: articles.map((a) => a.id) });
  return new NextResponse(xml, {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Content-Disposition": `attachment; filename="${batchId}.xml"`,
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}
