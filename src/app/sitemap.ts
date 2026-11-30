import type { MetadataRoute } from "next";
import { getAuthorHandles, getEditorialBoard } from "@/lib/authors/queries";
import { siteUrl } from "@/lib/env";
import { createPublicClient } from "@/lib/supabase/server";

// Generated per request so newly published papers appear immediately.
export const dynamic = "force-dynamic";

/** Every indexable public URL: pages, papers, discipline and issue landings, author pages. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const site = siteUrl();
  const pages: MetadataRoute.Sitemap = [
    { url: `${site}/`, changeFrequency: "daily", priority: 1 },
    { url: `${site}/archive`, changeFrequency: "daily", priority: 0.9 },
    { url: `${site}/about`, changeFrequency: "monthly", priority: 0.6 },
    { url: `${site}/guidelines`, changeFrequency: "monthly", priority: 0.6 },
    { url: `${site}/about/ethics`, changeFrequency: "yearly", priority: 0.4 },
    { url: `${site}/about/contact`, changeFrequency: "yearly", priority: 0.4 },
    { url: `${site}/privacy`, changeFrequency: "yearly", priority: 0.2 },
    { url: `${site}/terms`, changeFrequency: "yearly", priority: 0.2 },
  ];
  try {
    const supabase = createPublicClient();
    const [{ data }, { data: disciplines }, { data: issues }, authors, board] = await Promise.all([
      supabase
        .from("articles")
        .select("slug, published_at, version:submission_versions!articles_version_id_fkey(published_at)")
        .order("published_at", { ascending: false })
        .limit(40000),
      supabase.from("disciplines").select("slug").eq("active", true).order("sort"),
      supabase.rpc("archive_issues"),
      getAuthorHandles(),
      getEditorialBoard(),
    ]);
    const articles = ((data ?? []) as unknown as { slug: string; published_at: string; version: { published_at: string | null } | null }[]).map((a) => ({
      url: `${site}/articles/${a.slug}`,
      // A correction republishes the paper: use the current version's date.
      lastModified: new Date(a.version?.published_at ?? a.published_at),
      changeFrequency: "monthly" as const,
      priority: 0.8,
    }));
    const landings: MetadataRoute.Sitemap = [
      ...(disciplines ?? []).map((d) => ({ url: `${site}/archive?discipline=${d.slug}`, changeFrequency: "weekly" as const, priority: 0.6 })),
      ...((issues ?? []) as { volume: number; issue: number }[]).map((i) => ({ url: `${site}/archive?volume=${i.volume}&issue=${i.issue}`, changeFrequency: "monthly" as const, priority: 0.6 })),
    ];
    const people: MetadataRoute.Sitemap = authors.map((a) => ({ url: `${site}/authors/${a.handle}`, lastModified: new Date(a.updated_at), changeFrequency: "monthly" as const, priority: 0.5 }));
    const boardPage: MetadataRoute.Sitemap = board.length ? [{ url: `${site}/about/editorial-board`, changeFrequency: "monthly", priority: 0.5 }] : [];
    // Next.js writes <loc> verbatim: escape "&" (issue URLs) or the whole sitemap is invalid XML.
    return [...pages, ...boardPage, ...landings, ...articles, ...people].map((e) => ({ ...e, url: e.url.replace(/&(?!amp;)/g, "&amp;") }));
  } catch {
    return pages;
  }
}
