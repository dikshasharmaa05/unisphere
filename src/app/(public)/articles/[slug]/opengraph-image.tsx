import { ImageResponse } from "next/og";
import { journal } from "@/config/journal";
import { OG_SIZE, OgCard, ogFonts } from "@/lib/og/card";
import { createPublicClient } from "@/lib/supabase/server";

export const alt = "Article";
export const size = OG_SIZE;
export const contentType = "image/png";

/** Share card for a paper: discipline, title, first authors, paper number. */
export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  let title: string = journal.tagline;
  let eyebrow = "Peer-reviewed article";
  let footer: string = journal.fullTitle;
  let tone = "lime";
  try {
    const db = createPublicClient();
    const { data: a } = await db
      .from("articles")
      .select("paper_no, version_id, withdrawn_at, version:submission_versions!articles_version_id_fkey(title), discipline:disciplines(name, tone)")
      .eq("slug", slug)
      .maybeSingle();
    if (a) {
      const r = a as unknown as { paper_no: number; version_id: string; withdrawn_at: string | null; version: { title: string } | null; discipline: { name: string; tone: string } | null };
      const { data: authors } = await db.rpc("published_authors", { p_version: r.version_id });
      const names = (authors ?? []).map((x) => x.full_name);
      title = r.version?.title || title;
      eyebrow = r.withdrawn_at ? "Withdrawn" : (r.discipline?.name ?? eyebrow);
      tone = r.withdrawn_at ? "pink" : (r.discipline?.tone ?? tone);
      footer = `${names.slice(0, 3).join(", ")}${names.length > 3 ? " et al." : ""} · Paper No. ${r.paper_no} · ${journal.name}`;
    }
  } catch {
    /* fall back to the journal card */
  }
  return new ImageResponse(<OgCard eyebrow={eyebrow} title={title} footer={footer} tone={tone} />, { ...size, fonts: await ogFonts() });
}
