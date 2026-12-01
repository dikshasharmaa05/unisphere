/**
 * Live Phase 9 test: change requests (corrections & withdrawals) + version history.
 * Seeds two published papers (one with full text + a typeset final PDF) → visitor / non-author
 * can't request → author requests a correction (validation, one-open rule, cancel, resend) →
 * dashboard shows it → editor approves → edits the draft (abstract + full text) → publishes →
 * public v2 with "Corrected" notice, outdated PDF removed, v1 readable via history (noindex) →
 * decline flow + discard flow → withdrawal flow → 360px → cleanup.
 *
 *   node --env-file=.env.local scripts/e2e-changes.mjs   (app running on BASE_URL)
 */
import { createClient } from "@supabase/supabase-js";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const admin = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

const stamp = Date.now();
const mk = (r, name) => ({ email: `e2e.${r}.${stamp}@unisphere-e2e.invalid`, password: `${r}-${stamp}-Pw`, name });
const U = { author: mk("author", "Ada Author"), editor: mk("editor", "Eva Editor"), reader: mk("reader", "Rita Reader") };
const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
};
const created = { users: [], submissions: [], articles: [] };
const pdf = Buffer.from("%PDF-1.4\n%%EOF\n");
const OLD_ABS = `Original abstract ${stamp}: we measured sleep for four days across twelve schools in the study.`;
const NEW_ABS = `Corrected abstract ${stamp}: we measured sleep for four weeks across twelve schools in the study.`;
const OLD_BODY = `Original body sentence ${stamp}.`;
const NEW_BODY = `Corrected body sentence ${stamp}.`;

async function mkUser(u, roles) {
  const { data, error } = await admin.auth.admin.createUser({ email: u.email, password: u.password, email_confirm: true, user_metadata: { full_name: u.name, affiliation: "Test University" } });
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
  await p.waitForURL((x) => x.pathname === next.split("?")[0], { timeout: 20000 });
  return p;
}
async function poll(fn, ms = 15000) {
  const t = Date.now();
  while (Date.now() - t < ms) {
    const v = await fn();
    if (v) return v;
    await new Promise((r) => setTimeout(r, 400));
  }
  return null;
}
async function publish(au, ed, title, abstract, body) {
  const { data: sid } = await au.rpc("create_submission_draft", { p_discipline_id: 1 });
  created.submissions.push(sid);
  const { data: v } = await au.from("submission_versions").select("id").eq("submission_id", sid).single();
  await au.from("submission_versions").update({ title, abstract }).eq("id", v.id);
  const path = `${sid}/${v.id}/manuscript.pdf`;
  await au.storage.from("submissions").upload(path, pdf, { contentType: "application/pdf" });
  await au.from("submission_files").insert({ submission_id: sid, version_id: v.id, kind: "manuscript", storage_path: path, file_name: "manuscript.pdf", mime_type: "application/pdf", bytes: pdf.length });
  for (const [c, fn, args] of [[au, "submit_submission", { p_submission: sid }], [ed, "record_decision", { p_submission: sid, p_decision: "accept" }]]) {
    const r = await c.rpc(fn, args);
    if (r.error) throw new Error(`${fn}: ${r.error.message}`);
  }
  if (body) await ed.rpc("set_version_body", { p_version: v.id, p_body_html: `<h2>Introduction</h2><p>${body}</p>` });
  const { data: id, error } = await ed.rpc("publish_submission", { p_submission: sid });
  if (error) throw new Error(error.message);
  created.articles.push(id);
  return (await admin.from("articles").select("id, slug").eq("id", id).single()).data;
}
const reqOf = async (articleId) => (await admin.from("change_requests").select("id, status, type, decision_note, resulting_version_id").eq("article_id", articleId).order("created_at", { ascending: false }).limit(1).maybeSingle()).data;

const browser = await chromium.launch();
try {
  for (const [u, roles] of [[U.author, []], [U.editor, ["editor"]], [U.reader, []]]) await mkUser(u, roles);
  const au = await apiClient(U.author);
  const ed = await apiClient(U.editor);
  const A = await publish(au, ed, `Changes E2E: sleep study ${stamp}`, OLD_ABS, OLD_BODY);
  const B = await publish(au, ed, `Changes E2E: to withdraw ${stamp}`, `Second paper ${stamp}. An abstract long enough to pass the submission checks easily.`);
  const pdfPath = `${A.id}/final-${stamp}.pdf`;
  await ed.storage.from("final-pdfs").upload(pdfPath, pdf, { contentType: "application/pdf" });
  await ed.from("articles").update({ final_pdf_path: pdfPath }).eq("id", A.id);
  const aUrl = `${BASE}/articles/${A.slug}`;
  check("seeded papers (+ final PDF)", !!A && !!B);

  // 1. Visitor and non-author
  const anonCtx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const an = await anonCtx.newPage();
  await an.goto(aUrl);
  check("visitor: sign-in prompt on author card", await an.getByRole("button", { name: "Sign in to request a change" }).isVisible());
  const rdCtx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const rd = await signIn(rdCtx, U.reader, `/articles/${A.slug}`);
  check("non-author: told only authors can request", await rd.getByText("Only the paper’s authors can send requests").waitFor({ timeout: 15000 }).then(() => true, () => false));
  const sneak = await (await apiClient(U.reader)).from("change_requests").insert({ article_id: A.id, type: "withdrawal", reason: "I am not an author but want this gone." });
  check("non-author insert refused (RLS)", !!sneak.error);

  // 2. Author requests a correction
  const auCtx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const ap = await signIn(auCtx, U.author, `/articles/${A.slug}`);
  await ap.getByRole("button", { name: "Request a change" }).click();
  const dlg = ap.getByRole("dialog");
  await dlg.getByLabel("Reason").fill("The abstract says days instead of weeks.");
  await dlg.getByRole("button", { name: "Send request" }).click();
  check("correction needs proposed changes", await dlg.getByText("Describe the correction").waitFor({ timeout: 10000 }).then(() => true, () => false));
  await dlg.getByLabel("Proposed changes").fill("Abstract, sentence 1: “four days” → “four weeks”. Same in the Introduction.");
  await dlg.getByRole("button", { name: "Send request" }).click();
  await ap.getByText("Request sent.").waitFor({ timeout: 15000 });
  check("request sent (pending)", (await reqOf(A.id))?.status === "pending");
  await ap.getByText("Waiting for the editors").waitFor({ timeout: 15000 });
  check("card shows status; no second request button", (await ap.getByRole("button", { name: "Request a change" }).count()) === 0);
  const dup = await au.from("change_requests").insert({ article_id: A.id, type: "withdrawal", reason: "Second request while one is open." });
  check("one open request per paper (DB)", !!dup.error);
  await ap.getByRole("button", { name: "Cancel request" }).click();
  check("author cancels pending request", !!(await poll(async () => ((await reqOf(A.id)) === null ? true : null))));
  await ap.getByRole("button", { name: "Request a change" }).waitFor({ timeout: 15000 });
  await ap.getByRole("button", { name: "Request a change" }).click();
  await dlg.getByLabel("Reason").fill("The abstract says days instead of weeks.");
  await dlg.getByLabel("Proposed changes").fill("Abstract, sentence 1: “four days” → “four weeks”. Same in the Introduction.");
  await dlg.getByRole("button", { name: "Send request" }).click();
  await ap.getByText("Request sent.").waitFor({ timeout: 15000 });
  await ap.goto(`${BASE}/dashboard`);
  check("dashboard lists the request", (await ap.getByRole("heading", { name: "Change requests" }).isVisible()) && (await ap.getByText("Waiting for the editors").isVisible()));

  // 3. Editor approves → edits draft → publishes
  const edCtx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const ep = await signIn(edCtx, U.editor, "/admin/change-requests");
  check("sidebar badge counts requests", /[1-9]/.test((await ep.getByRole("link", { name: /Change requests/ }).first().textContent()) ?? ""));
  const card = ep.getByRole("article", { name: /correction request for paper/ });
  check("queue shows request, requester and proposed changes", (await card.getByText(U.author.email, { exact: false }).isVisible()) && (await card.getByText("“four days” → “four weeks”", { exact: false }).isVisible()));
  await card.getByRole("button", { name: /Approve & start correction/ }).click();
  await ep.getByRole("dialog").getByLabel("Note to the author").fill("Thanks — fixing now.");
  await ep.getByRole("dialog").getByRole("button", { name: "Approve & open draft" }).click();
  await ep.waitForURL(/\/admin\/change-requests\/[0-9a-f-]{36}/, { timeout: 15000 });
  const cr = await reqOf(A.id);
  check("approved → draft v2 opened", cr?.status === "approved" && !!cr.resulting_version_id);
  await ep.getByLabel("Abstract").fill(NEW_ABS);
  await ep.getByRole("button", { name: "Save details" }).click();
  await ep.getByText("Correction details saved").waitFor({ timeout: 15000 });
  const body = ep.getByLabel("Body (HTML)");
  await body.fill((await body.inputValue()).replace(OLD_BODY, NEW_BODY));
  await ep.getByRole("button", { name: "Save full text" }).click();
  await ep.getByText("Full text saved.").waitFor({ timeout: 15000 });
  await an.goto(aUrl);
  check("draft not public before publishing", (await an.getByText(OLD_ABS).isVisible()) && !(await an.content()).includes(NEW_ABS));
  await ep.getByRole("button", { name: "Publish correction" }).click();
  await ep.getByRole("dialog").getByRole("button", { name: "Publish" }).click();
  await ep.waitForURL(/tab=completed/, { timeout: 20000 });
  const art = (await admin.from("articles").select("final_pdf_path, version:submission_versions!articles_version_id_fkey(version, abstract)").eq("id", A.id).single()).data;
  check("correction published as v2", art.version.version === 2 && art.version.abstract === NEW_ABS);
  const { data: left } = await admin.storage.from("final-pdfs").list(A.id);
  check("outdated final PDF cleared (row + file)", art.final_pdf_path === null && (left ?? []).length === 0);
  check("request completed", (await reqOf(A.id))?.status === "completed");

  // 4. Public: corrected notice + history
  await an.goto(aUrl);
  check("public shows corrected abstract", await an.getByText(NEW_ABS).isVisible());
  check("“Corrected on” notice", (await an.getByText(/Corrected on/).isVisible()) && (await an.getByText("Corrected", { exact: true }).first().isVisible()));
  const hist = an.getByRole("region", { name: "Version history" }).or(an.locator("section[aria-labelledby=history]"));
  check("history lists v2 (current) and v1", (await hist.getByText("Current").isVisible()) && (await hist.getByText("Original publication").isVisible()));
  await hist.getByRole("link", { name: /v1/ }).click();
  await an.waitForURL(/\?v=1/, { timeout: 15000 });
  check("v1 readable with banner", (await an.getByText("You’re reading version 1").isVisible()) && (await an.getByText(OLD_ABS).isVisible()));
  check("old version is noindex", ((await an.locator('meta[name="robots"]').getAttribute("content")) ?? "").includes("noindex"));
  check("citation meta stays on current version", ((await an.locator('meta[name="citation_title"]').getAttribute("content")) ?? "").includes("Changes E2E: sleep study"));
  await rd.goto(`${aUrl}?v=1`);
  check("member reads v1 full text", await rd.getByText(OLD_BODY).isVisible());
  await rd.goto(aUrl);
  check("member reads corrected full text", await rd.getByText(NEW_BODY).isVisible());
  await ap.goto(aUrl);
  check("author card shows Done + note", (await ap.getByText("Done", { exact: true }).isVisible()) && (await ap.getByText("Thanks — fixing now.", { exact: false }).isVisible()));

  // 5. Decline flow
  await au.from("change_requests").insert({ article_id: A.id, type: "correction", reason: "Change the title wording please.", proposed_changes: "Title: use “pupils” instead of “students”." });
  await ep.goto(`${BASE}/admin/change-requests`);
  await ep.getByRole("article", { name: /correction request for paper/ }).getByRole("button", { name: "Decline…" }).click();
  await ep.getByRole("dialog").getByLabel("Note to the author").fill("The title is fine as published.");
  await ep.getByRole("dialog").getByRole("button", { name: "Decline" }).click();
  check("editor declines with note", !!(await poll(async () => ((await reqOf(A.id))?.status === "rejected" ? true : null))));
  await ap.goto(`${BASE}/dashboard`);
  check("author sees decline note on dashboard", await ap.getByText("The title is fine as published.").isVisible());

  // 6. Discard flow
  await au.from("change_requests").insert({ article_id: A.id, type: "correction", reason: "Fix the affiliation spelling.", proposed_changes: "Affiliation: “Universty” → “University”." });
  const cr3 = await reqOf(A.id);
  await ed.rpc("decide_change_request", { p_request: cr3.id, p_approve: true });
  await ed.rpc("start_correction", { p_request: cr3.id });
  await ep.goto(`${BASE}/admin/change-requests?tab=in_progress`);
  await ep.getByRole("button", { name: "Discard…" }).click();
  await ep.getByRole("dialog").getByLabel("Note to the author").fill("Spelling was already correct.");
  await ep.getByRole("dialog").getByRole("button", { name: "Discard" }).click();
  const after = await poll(async () => { const r = await reqOf(A.id); return r?.status === "rejected" ? r : null; });
  const ver = (await admin.from("articles").select("version:submission_versions!articles_version_id_fkey(version)").eq("id", A.id).single()).data;
  check("discard: request declined, draft gone, public v2 unchanged", !!after && after.resulting_version_id === null && ver.version.version === 2);

  // 7. Withdrawal
  await ap.goto(`${BASE}/articles/${B.slug}`);
  await ap.getByRole("button", { name: "Request a change" }).click();
  await ap.getByRole("dialog").getByRole("radio", { name: /Withdrawal/ }).check();
  check("withdrawal warning shown", await ap.getByRole("dialog").getByText("marked withdrawn", { exact: false }).isVisible());
  await ap.getByRole("dialog").getByLabel("Reason").fill("We found an error in the analysis that changes the conclusions.");
  await ap.getByRole("dialog").getByRole("button", { name: "Send request" }).click();
  await ap.getByText("Request sent.").waitFor({ timeout: 15000 });
  await ep.goto(`${BASE}/admin/change-requests`);
  await ep.getByRole("article", { name: /withdrawal request for paper/ }).getByRole("button", { name: "Approve withdrawal…" }).click();
  await ep.getByRole("dialog").getByLabel("Public withdrawal notice").fill(`Withdrawn at the authors’ request (${stamp}).`);
  await ep.getByRole("dialog").getByRole("button", { name: "Withdraw paper" }).click();
  check("paper withdrawn", !!(await poll(async () => ((await admin.from("articles").select("withdrawn_at").eq("id", B.id).single()).data?.withdrawn_at ? true : null))));
  await an.goto(`${BASE}/articles/${B.slug}`);
  check("withdrawal notice public", (await an.getByText(/This article was withdrawn/).isVisible()) && (await an.getByText(`Withdrawn at the authors’ request (${stamp}).`).isVisible()));
  check("withdrawn: discussion closed, no request card", (await an.getByText("Discussion is closed").isVisible()) && (await an.getByText("Are you an author of this paper?").count()) === 0);

  // 8. Phone layout
  const ph = await browser.newContext({ viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true });
  const pe = await signIn(ph, U.editor, "/admin/change-requests");
  for (const path of ["/admin/change-requests?tab=completed", "/admin/change-requests?tab=rejected", `/articles/${A.slug}`, `/articles/${A.slug}?v=1`]) {
    await pe.goto(`${BASE}${path}`);
    await pe.waitForTimeout(400);
    const w = await pe.evaluate(() => document.documentElement.scrollWidth);
    check(`360px ${path.replace(A.slug, ":slug")}: no horizontal scroll`, w <= 360, `${w}px`);
  }
  const pa = await signIn(await browser.newContext({ viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true }), U.author, "/dashboard");
  check("360px /dashboard: no horizontal scroll", (await pa.evaluate(() => document.documentElement.scrollWidth)) <= 360);
  await an.goto(aUrl);
  await an.screenshot({ path: "e2e-changes.png", fullPage: true });
  await ep.goto(`${BASE}/admin/change-requests?tab=completed`);
  await ep.screenshot({ path: "e2e-changes-admin.png", fullPage: true });
  await ph.close();
} catch (e) {
  check("unexpected error", false, e.message.split("\n")[0]);
} finally {
  for (const id of created.articles) {
    const { data: o } = await admin.storage.from("final-pdfs").list(id);
    if (o?.length) await admin.storage.from("final-pdfs").remove(o.map((x) => `${id}/${x.name}`));
  }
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
  for (const id of created.users) await admin.auth.admin.deleteUser(id);
  const { count } = await admin.from("change_requests").select("id", { count: "exact", head: true }).in("article_id", created.articles.length ? created.articles : ["00000000-0000-0000-0000-000000000000"]);
  check("cleanup removed test data", (count ?? 0) === 0);
  // Notifications triggered by this run (recorded in email_outbox; the test server runs with EMAIL_DISABLED=true).
  await new Promise((r) => setTimeout(r, 1500));
  await admin.from("email_outbox").delete().gte("created_at", new Date(stamp - 5000).toISOString());
  await browser.close();
}
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
