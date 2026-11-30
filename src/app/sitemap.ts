import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/env";
import { createPublicClient } from "@/lib/supabase/server";

// Generated per request so newly published papers appear immediately.
export const dynamic = "force-dynamic";

/** Static public pages + every published article (Google Scholar and Search discover papers from here). */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const site = siteUrl();
  const pages: MetadataRoute.Sitemap = [
    { url: `${site}/`, changeFrequency: "daily", priority: 1 },
    { url: `${site}/archive`, changeFrequency: "daily", priority: 0.9 },
    // /guidelines and /about join once they have real content (still placeholders, noindex).
    { url: `${site}/privacy`, changeFrequency: "yearly", priority: 0.2 },
    { url: `${site}/terms`, changeFrequency: "yearly", priority: 0.2 },
  ];
  try {
    const supabase = createPublicClient();
    const { data } = await supabase
      .from("articles")
      .select("slug, published_at, version:submission_versions!articles_version_id_fkey(published_at)")
      .order("published_at", { ascending: false })
      .limit(45000);
    const articles = ((data ?? []) as unknown as { slug: string; published_at: string; version: { published_at: string | null } | null }[]).map((a) => ({
      url: `${site}/articles/${a.slug}`,
      // A correction republishes the paper: use the current version's date.
      lastModified: new Date(a.version?.published_at ?? a.published_at),
      changeFrequency: "monthly" as const,
      priority: 0.8,
    }));
    return [...pages, ...articles];
  } catch {
    return pages;
  }
}
