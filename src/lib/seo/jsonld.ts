import { siteUrl } from "@/lib/env";

/** schema.org BreadcrumbList from [label, path] pairs (path relative to the site root). */
export function breadcrumbLd(items: [string, string][]) {
  const site = siteUrl();
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map(([name, path], i) => ({ "@type": "ListItem", position: i + 1, name, item: `${site}${path}` })),
  };
}

/** Safe JSON for <script type="application/ld+json"> (no "</script>" breakouts). */
export const ldJson = (data: unknown) => JSON.stringify(data).replace(/</g, "\\u003c");

/** Meta description: whole words, ≤ max chars, single line. */
export function metaDescription(text: string, max = 158): string {
  const t = text.replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), max - 30)).replace(/[,.;:–—-]+$/, "")}…`;
}
