# SEO — what's built and what to do after launch

## Built into the site

| Item | Where |
|---|---|
| Server-rendered HTML (titles, abstracts, author lists, links are in the page source) | all public pages are Server Components |
| `sitemap.xml` (pages, every paper, discipline + issue pages, author pages) | `src/app/sitemap.ts` — live, `&` escaped |
| `robots.txt` (public site + PDFs crawlable; private areas blocked; previews fully blocked) | `src/app/robots.ts` |
| Googlebot can read full text (verified by reverse DNS, never by user-agent alone) | `lib/crawler/verify.ts` |
| Canonical URL on every indexable page | `alternates.canonical` in each page's metadata |
| Unique title + meta description (≤160 chars) per page | page metadata; `metaDescription()` in `lib/seo/jsonld.ts` |
| One `<h1>` per page | checked by `scripts/e2e-seo.mjs` |
| Breadcrumbs (visible + `BreadcrumbList` JSON-LD) | articles, archive landings, author pages, about/guidelines |
| Structured data: `ScholarlyArticle` (paywalled-content markup), `Periodical` + site search, `ProfilePage`/`Person` | article, home, author pages |
| Google Scholar `citation_*` meta tags + PDF | article page |
| Author pages with bio, affiliation, ORCID (E-E-A-T) | `/authors/[handle]`, linked from every paper |
| Editorial board from the database | `/about/editorial-board` (noindex only while empty) |
| Internal links: discipline + issue landing pages, “More in …” on papers, author ↔ paper links | archive, article page |
| Share cards (Open Graph / Twitter) | `opengraph-image.tsx` |
| No layout shift, alt text, no 404s / redirect chains | checked by `scripts/e2e-seo.mjs` and Lighthouse |
| Images: next/image serves AVIF/WebP | `next.config.ts` |

Placeholder pages are only noindexed while they have no real content (currently: the
editorial board until a member is added). Private pages (dashboard, desk, sign-in…) are
noindex by design.

## After launch — needs the journal's own accounts

1. **Google Search Console** (search.google.com/search-console)
   - Add property → *URL prefix* → your site URL.
   - Choose *HTML tag* verification, copy the `content="…"` code, add it in Vercel as
     `GOOGLE_SITE_VERIFICATION`, redeploy, click *Verify*.
   - *Sitemaps* → submit `sitemap.xml`.
   - *URL inspection* → request indexing for the homepage and a few papers.
2. **Bing Webmaster Tools** — same, with `BING_SITE_VERIFICATION` (or import from Search Console).
3. **Google Scholar** — no submission form: Scholar finds papers through the sitemap and the
   `citation_*` tags. Allow a few weeks after the first papers are published; check with a
   Scholar search for a paper title. Their inclusion guidelines are already met.
4. **Custom domain** — set it in Vercel and update `NEXT_PUBLIC_SITE_URL`; the sitemap,
   canonicals and share cards follow automatically. Re-submit the sitemap for the new domain.
5. **Crossref DOIs** — register DOIs (desk → DOIs & Crossref) so papers resolve from doi.org.

## Off-site (can't be done in code)

- **Backlinks**: listings in DOAJ, ROAD, Index Copernicus and similar; links from authors'
  university profile pages and ORCID records (authors can add their paper URLs/DOIs);
  announcements on scholarly mailing lists and societies in each discipline. Paid or
  link-scheme backlinks hurt rankings — avoid.
- **Content**: papers are written by their authors. Replace the remaining `[placeholders]`
  (journal identity, contact details, fees, review times) with real values, and have the
  journal team review the About / Guidelines / Ethics copy in their own words.
- **Speed in production**: Vercel serves from the edge; keep the Supabase project in the same
  region as the Vercel functions for the fastest server response.
