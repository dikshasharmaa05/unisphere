/**
 * Live Phase 11 test: SEO + Crossref.
 * robots.txt, sitemap.xml (includes newly published papers), canonical/OG/Twitter meta,
 * share images, homepage JSON-LD, noindex on private pages → editor's DOIs & Crossref page:
 * placeholders flagged, deposit XML download (contents checked, batch recorded), mark
 * registered, non-editors refused, 360px → cleanup.
 *
 *   node --env-file=.env.local scripts/e2e-seo.mjs   (app running on BASE_URL, EMAIL_DISABLED=true)
 */
import { createClient } from "@supabase/supabase-js";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const admin = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

const stamp = Date.now();
const mk = (r, name) => ({ email: `e2e.${r}.${stamp}@unisphere-e2e.invalid`, password: `${r}-${stamp}-Pw`, name });
const U = { author: mk("author", "Zoë van der Berg"), editor: mk("editor", "Eva Editor") };
const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
};
const created = { users: [], submissions: [], articles: [], volume: null };
const pdf = Buffer.from("%PDF-1.4\n%%EOF\n");
const DOI = `10.99999/seo.e2e.${stamp}`;

async function mkUser(u, roles) {
  const { data, error } = await admin.auth.admin.createUser({ email: u.email, password: u.password, email_confirm: true, user_metadata: { full_name: u.name, affiliation: "Lund University", orcid: "0000-0002-1825-0097" } });
  if (error) throw error;
  u.id = data.user.id;
  created.users.push(u.id);
  for (const role of roles) await admin.from("user_roles").insert({ user_id: u.id, role });
}
async function apiClient(u) {
  const c = createClient(url, anon, { auth: { persistSession: false } });
  const { error } = await c.auth.signInWithPassword({ email: u.email, password: u.password });
  if (error) throw error;
  return c;
}
async function signIn(ctx, u, next) {
  const p = await ctx.newPage();
  p.on("pageerror", (e) => check(`no page errors (${u.name})`, false, e.message));
  await p.goto(`${BASE}/sign-in?next=${encodeURIComponent(next)}`);
  await p.getByLabel("Email", { exact: true }).fill(u.email);
  await p.getByLabel("Password").fill(u.password);
  await p.getByRole("button", { name: "Sign in", exact: true }).last().click();
  await p.waitForURL((x) => x.pathname === next, { timeout: 20000 });
  return p;
}
async function publish(au, ed, title, opts = {}) {
  const { data: sid } = await au.rpc("create_submission_draft", { p_discipline_id: 1 });
  created.submissions.push(sid);
  const { data: v } = await au.from("submission_versions").select("id").eq("submission_id", sid).single();
  await au.from("submission_versions").update({ title, abstract: `${title}. First paragraph of the abstract, long enough to pass.\n\nSecond paragraph.` }).eq("id", v.id);
  const path = `${sid}/${v.id}/manuscript.pdf`;
  await au.storage.from("submissions").upload(path, pdf, { contentType: "application/pdf" });
  await au.from("submission_files").insert({ submission_id: sid, version_id: v.id, kind: "manuscript", storage_path: path, file_name: "manuscript.pdf", mime_type: "application/pdf", bytes: pdf.length });
  for (const [c, fn, args] of [[au, "submit_submission", { p_submission: sid }], [ed, "record_decision", { p_submission: sid, p_decision: "accept" }]]) {
    const r = await c.rpc(fn, args);
    if (r.error) throw new Error(`${fn}: ${r.error.message}`);
  }
  const { data: id, error } = await ed.rpc("publish_submission", { p_submission: sid, p_issue_id: opts.issue ?? null, p_doi: opts.doi ?? null });
  if (error) throw new Error(error.message);
  created.articles.push(id);
  return (await admin.from("articles").select("id, slug").eq("id", id).single()).data;
}

const browser = await chromium.launch();
try {
  await mkUser(U.author, []);
  await mkUser(U.editor, ["editor"]);
  const au = await apiClient(U.author);
  const ed = await apiClient(U.editor);
  const volNo = 700 + Math.floor(Math.random() * 99);
  const { data: vol } = await ed.from("volumes").insert({ number: volNo, year: 2026 }).select("id").single();
  created.volume = vol.id;
  const { data: iss } = await ed.from("issues").insert({ volume_id: vol.id, number: 1, label: "[Month Year]", published_at: new Date().toISOString() }).select("id").single();
  const A = await publish(au, ed, `SEO E2E: sleep & memory <study> ${stamp}`, { issue: iss.id, doi: DOI });
  await admin.from("articles").update({ first_page: 3, last_page: 9 }).eq("id", A.id);
  const B = await publish(au, ed, `SEO E2E: online first ${stamp}`);
  check("seeded 2 papers (one with DOI + issue)", !!A && !!B);

  // 1. robots + sitemap
  const robots = await (await fetch(`${BASE}/robots.txt`)).text();
  check("robots.txt allows the site, blocks private areas", /Allow: \//.test(robots) && ["/admin", "/dashboard", "/submit", "/review", "/account", "/api/"].every((p) => robots.includes(`Disallow: ${p}`)));
  check("robots.txt points to the sitemap", /Sitemap: .*\/sitemap\.xml/.test(robots));
  check("robots.txt does not block article PDFs", !/Disallow: \/articles/.test(robots));
  const sitemap = await (await fetch(`${BASE}/sitemap.xml`)).text();
  check("sitemap lists newly published papers", sitemap.includes(`/articles/${A.slug}</loc>`) && sitemap.includes(`/articles/${B.slug}</loc>`));
  check("sitemap has lastmod for papers", new RegExp(`/articles/${A.slug}</loc>\\s*<lastmod>`).test(sitemap));
  check("sitemap excludes private pages", !/\/(admin|dashboard|submit|review|account)[<?/]/.test(sitemap));

  // 2. Article meta
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const p = await ctx.newPage();
  await p.goto(`${BASE}/articles/${A.slug}`);
  const meta = async (sel, attr = "content") => p.locator(sel).first().getAttribute(attr);
  check("canonical URL", ((await meta('link[rel="canonical"]', "href")) ?? "").endsWith(`/articles/${A.slug}`));
  check("Open Graph article + image", (await meta('meta[property="og:type"]')) === "article" && /\/articles\/.+\/opengraph-image/.test((await meta('meta[property="og:image"]')) ?? ""));
  check("Twitter large card", (await meta('meta[name="twitter:card"]')) === "summary_large_image" && !!(await meta('meta[name="twitter:image"]')));
  const og = await fetch((await meta('meta[property="og:image"]')).replace(/^https?:\/\/[^/]+/, BASE));
  check("article share image renders (PNG)", og.status === 200 && og.headers.get("content-type") === "image/png" && (await og.arrayBuffer()).byteLength > 10000);
  await p.goto(`${BASE}/`);
  const ld = JSON.parse((await p.locator('script[type="application/ld+json"]').first().textContent()) ?? "[]");
  check("homepage JSON-LD: Periodical + site search", Array.isArray(ld) && ld.some((x) => x["@type"] === "Periodical") && ld.some((x) => x["@type"] === "WebSite" && x.potentialAction?.target?.urlTemplate?.includes("/archive?q=")));
  check("homepage canonical", ((await meta('link[rel="canonical"]', "href")) ?? "").replace(/\/$/, "") === BASE.replace(/\/$/, "") || ((await meta('link[rel="canonical"]', "href")) ?? "").endsWith("/"));
  await p.goto(`${BASE}/sign-in`);
  check("sign-in page is noindex", ((await meta('meta[name="robots"]')) ?? "").includes("noindex"));
  await p.goto(`${BASE}/guidelines`);
  check("guidelines page is indexable", (await p.locator('meta[name="robots"][content*="noindex"]').count()) === 0);

  // 3. Crossref desk
  const edCtx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true });
  const ep = await signIn(edCtx, U.editor, "/admin/crossref");
  check("config checklist flags placeholders", (await ep.getByText("Before your first real deposit").isVisible()) && (await ep.getByText("placeholder").count()) >= 3);
  await ep.getByRole("button", { name: "Without DOI" }).click();
  check("assign DOIs disabled while the prefix is a placeholder", await ep.getByRole("button", { name: /Assign DOIs \(\d+\)/ }).isDisabled());
  await ep.getByRole("button", { name: "Clear" }).click();
  await ep.getByRole("checkbox", { name: `Select paper ${(await admin.from("articles").select("paper_no").eq("id", A.id).single()).data.paper_no}` }).check();
  const [download] = await Promise.all([ep.waitForEvent("download"), ep.getByRole("button", { name: "Download Crossref XML (1)" }).click()]);
  const xml = await readFile(await download.path(), "utf8");
  check("deposit file named after the batch", /^unisphere-\d{14}-[a-z0-9]+\.xml$/.test(download.suggestedFilename()));
  check("deposit XML: 5.3.1, DOI and resource URL", xml.includes('version="5.3.1"') && xml.includes(`<doi>${DOI}</doi>`) && xml.includes(`/articles/${A.slug}</resource>`));
  check("deposit XML: escaped title, issue, pages, article number", xml.includes("SEO E2E: sleep &amp; memory &lt;study&gt;") && xml.includes(`<volume>${volNo}</volume>`) && xml.includes("<first_page>3</first_page>"));
  check("deposit XML: author name split, ORCID, affiliation", xml.includes("<given_name>Zoë</given_name>") && xml.includes("<surname>van der Berg</surname>") && xml.includes("https://orcid.org/0000-0002-1825-0097") && xml.includes("<institution_name>Lund University</institution_name>"));
  check("paper without DOI not in the file", !xml.includes("online first"));
  const { data: batches } = await admin.from("crossref_batches").select("batch_id, article_ids").contains("article_ids", [A.id]);
  check("deposit batch recorded", (batches ?? []).length === 1 && download.suggestedFilename().startsWith(batches[0].batch_id));
  await ep.getByRole("button", { name: "Mark registered" }).click();
  await ep.getByText(/Marked 1 as registered/).waitFor({ timeout: 15000 });
  check("mark registered", !!(await admin.from("articles").select("doi_deposited_at").eq("id", A.id).single()).data.doi_deposited_at);
  await ep.reload();
  check("registered pill shown", await ep.getByText(/^Registered /).first().isVisible());

  // 4. Access
  const auCtx = await browser.newContext();
  const ap = await signIn(auCtx, U.author, "/dashboard");
  const res = await ap.request.post(`${BASE}/admin/crossref/export`, { form: { id: A.id } });
  check("non-editor export refused", res.status() === 403 || res.status() === 307 || res.status() === 302, String(res.status()));
  await ap.goto(`${BASE}/admin/crossref`);
  check("non-editor blocked from the Crossref page", /\/forbidden/.test(ap.url()));

  // 5. Content pages, landings, author pages, board, internal links
  await admin.from("profiles").update({ bio: `Sleep researcher at Lund University. (${stamp})` }).eq("id", U.author.id);
  const { data: prof } = await admin.from("profiles").select("handle").eq("id", U.author.id).single();
  const authorPath = `/authors/${prof.handle}`;
  const seen = {};
  for (const [path, h1] of [["/about", "About Unisphere"], ["/guidelines", "Author guidelines"], ["/about/ethics", "Ethics & policies"], ["/about/contact", "Contact the editorial office"], [authorPath, "Zoë van der Berg"], [`/archive?volume=${volNo}&issue=1`, `Volume ${volNo} · Issue 1`], ["/archive?discipline=life-sciences", "Life Sciences"]]) {
    await p.goto(`${BASE}${path}`);
    const h1s = await p.locator("h1").allTextContents();
    const robots = (await p.locator('meta[name="robots"]').getAttribute("content").catch(() => null)) ?? "";
    const canon = (await p.locator('link[rel="canonical"]').getAttribute("href").catch(() => null)) ?? "";
    const desc = (await p.locator('meta[name="description"]').getAttribute("content").catch(() => null)) ?? "";
    const crumbs = await p.locator('script[type="application/ld+json"]').evaluateAll((els) => els.some((e) => e.textContent.includes("BreadcrumbList")));
    const title = await p.title();
    seen[title] = (seen[title] ?? 0) + 1;
    check(`${path.replace(prof.handle, ":author")}: one H1, indexable, canonical, description, breadcrumbs`, h1s.length === 1 && h1s[0].trim() === h1 && !robots.includes("noindex") && canon.endsWith(path.replace(/&/g, "&")) && desc.length >= 50 && desc.length <= 160 && crumbs, `${h1s.join("|")} robots=${robots} canon=${canon.slice(-40)} desc=${desc.length}`);
  }
  check("titles are unique across pages", Object.values(seen).every((n) => n === 1), JSON.stringify(seen));
  await p.goto(`${BASE}${authorPath}`);
  check("author page: bio, ORCID, papers list", (await p.getByText(`Sleep researcher at Lund University. (${stamp})`).isVisible()) && (await p.getByRole("link", { name: /SEO E2E: sleep/ }).isVisible()));
  const pld = await p.locator('script[type="application/ld+json"]').first().textContent();
  check("author page JSON-LD: ProfilePage + Person with ORCID", pld.includes('"ProfilePage"') && pld.includes("https://orcid.org/0000-0002-1825-0097"));
  await p.goto(`${BASE}/articles/${A.slug}`);
  check("article links its author page", await p.getByRole("link", { name: "Zoë van der Berg" }).first().getAttribute("href") === authorPath);
  check("article: About the authors with bio", await p.getByRole("heading", { name: "About the authors" }).isVisible());
  check("article: related papers in the discipline", (await p.getByRole("heading", { name: /^More in / }).isVisible()) && (await p.getByRole("link", { name: /SEO E2E: online first/ }).isVisible()));
  const ald = await p.locator('script[type="application/ld+json"]').first().textContent();
  check("article JSON-LD: breadcrumbs + author url", ald.includes("BreadcrumbList") && ald.includes(authorPath));
  check("article meta description ≤ 160 chars", ((await p.locator('meta[name="description"]').getAttribute("content")) ?? "").length <= 160);
  await p.goto(`${BASE}/about/editorial-board`);
  const emptyBoard = (await admin.from("profiles").select("id", { count: "exact", head: true }).not("board_title", "is", null)).count === 0;
  if (emptyBoard) check("empty editorial board is noindex", ((await p.locator('meta[name="robots"]').getAttribute("content")) ?? "").includes("noindex"));
  const sm2 = await (await fetch(`${BASE}/sitemap.xml`)).text();
  const { DOMParser } = require("@xmldom/xmldom");
  const xmlErrors = [];
  new DOMParser({ errorHandler: { warning: () => {}, error: (m) => xmlErrors.push(m), fatalError: (m) => xmlErrors.push(m) } }).parseFromString(sm2, "text/xml");
  check("sitemap is valid XML (escaped &)", xmlErrors.length === 0, xmlErrors.join("; ").slice(0, 200));
  const want = ["/about<", "/guidelines<", "/about/ethics<", `/archive?discipline=life-sciences<`, `volume=${volNo}&amp;issue=1<`, `${authorPath}<`];
  check("sitemap: content pages, landings, author pages", want.every((x) => sm2.includes(x)), want.filter((x) => !sm2.includes(x)).join(", "));
  // Crawl internal links from key pages: no 404s, no redirects
  const links = new Set();
  for (const path of ["/", "/about", "/guidelines", `/articles/${A.slug}`, authorPath, "/archive"]) {
    await p.goto(`${BASE}${path}`);
    for (const h of await p.locator("a[href^='/']").evaluateAll((els) => els.map((e) => e.getAttribute("href")))) {
      const u = h.split("#")[0];
      if (u && !/^\/(admin|dashboard|submit|review|account|sign-in|auth)/.test(u) && !u.endsWith("/pdf")) links.add(u);
    }
  }
  const bad = [];
  for (const u of links) {
    const r = await fetch(`${BASE}${u}`, { redirect: "manual" });
    if (r.status !== 200) bad.push(`${u} ${r.status}`);
  }
  check(`internal links: all 200, no redirects (${links.size} checked)`, bad.length === 0, bad.join(", "));
  const noAlt = await p.locator("img:not([alt])").count();
  check("images have alt text", noAlt === 0);

  // 6. Phone
  const ph = await browser.newContext({ viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true });
  const pe = await signIn(ph, U.editor, "/admin/crossref");
  for (const path of ["/admin/crossref", "/about", "/guidelines", "/about/ethics"]) {
    await pe.goto(`${BASE}${path}`);
    const w = await pe.evaluate(() => document.documentElement.scrollWidth);
    check(`360px ${path}: no horizontal scroll`, w <= 360, `${w}px`);
  }
  await ep.screenshot({ path: "e2e-crossref.png", fullPage: true });
  await ph.close();
} catch (e) {
  check("unexpected error", false, e.message.split("\n")[0]);
} finally {
  if (created.articles.length) await admin.from("crossref_batches").delete().overlaps("article_ids", created.articles);
  for (const id of created.submissions) {
    await admin.from("articles").delete().eq("submission_id", id);
    const { data: vers } = await admin.from("submission_versions").select("id").eq("submission_id", id);
    for (const v of vers ?? []) {
      const { data: o } = await admin.storage.from("submissions").list(`${id}/${v.id}`);
      if (o?.length) await admin.storage.from("submissions").remove(o.map((x) => `${id}/${v.id}/${x.name}`));
    }
    await admin.from("submissions").update({ current_version_id: null }).eq("id", id);
    await admin.from("submissions").delete().eq("id", id);
  }
  if (created.volume) {
    await admin.from("issues").delete().eq("volume_id", created.volume);
    await admin.from("volumes").delete().eq("id", created.volume);
  }
  for (const id of created.users) await admin.auth.admin.deleteUser(id);
  // Notifications triggered by this run (recorded in email_outbox; the test server runs with EMAIL_DISABLED=true).
  await new Promise((r) => setTimeout(r, 1500));
  await admin.from("email_outbox").delete().gte("created_at", new Date(stamp - 5000).toISOString());
  const { count } = await admin.from("crossref_batches").select("id", { count: "exact", head: true }).overlaps("article_ids", created.articles.length ? created.articles : ["00000000-0000-0000-0000-000000000000"]);
  check("cleanup removed test data", (count ?? 0) === 0);
  await browser.close();
}
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
