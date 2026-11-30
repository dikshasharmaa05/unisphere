import "server-only";
import { createPublicClient } from "@/lib/supabase/server";

/** Latest papers in the same discipline (internal links between papers). */
export async function getRelated(disciplineSlug: string, excludeId: string, n = 3) {
  const { data } = await createPublicClient().rpc("search_articles", { p_discipline: disciplineSlug, p_sort: "newest", p_limit: n + 1 });
  return (data ?? []).filter((r) => r.article_id !== excludeId && !r.withdrawn).slice(0, n).map((r) => ({ slug: r.slug, title: r.title, paper_no: r.paper_no, authors: r.authors }));
}
