/**
 * Live Phase 8 test: discussion, moderation queue, reports, homepage likes.
 * Seeds two published papers (one withdrawn) → visitor sees an empty discussion + sign-in prompt →
 * reader posts (pending, private), deletes a draft → editor approves in the queue → public →
 * paper author replies (author badge) → another reader reports → editor removes with a note →
 * commenter sees the note → editor's own comment publishes at once → rate limit → HTML is
 * escaped → withdrawn paper is closed → homepage like for signed-in readers → 360px → cleanup.
 *
 *   node --env-file=.env.local scripts/e2e-discussion.mjs   (app running on BASE_URL)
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
const U = { author: mk("author", "Ada Author"), editor: mk("editor", "Eva Editor"), r1: mk("r1", "Rita Reader"), r2: mk("r2", "Ravi Reporter") };
const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
};
const created = { users: [], submissions: [], articles: [] };
const pdf = Buffer.from("%PDF-1.4\n%%EOF\n");
const C1 = `Did the sampling include rural schools? (${stamp})`;
const R1 = `Yes — four of the twelve sites were rural. (${stamp})`;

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
  await p.waitForURL((x) => x.pathname === next.split("#")[0], { timeout: 20000 });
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
const status = async (body) => (await admin.from("comments").select("status").eq("body", body).maybeSingle()).data?.status;
async function publish(au, ed, title, discipline = 1) {
  const { data: sid } = await au.rpc("create_submission_draft", { p_discipline_id: discipline });
  created.submissions.push(sid);
  const { data: v } = await au.from("submission_versions").select("id").eq("submission_id", sid).single();
  await au.from("submission_versions").update({ title, abstract: `${title}. An abstract long enough to pass the submission checks for the discussion test.` }).eq("id", v.id);
  const path = `${sid}/${v.id}/manuscript.pdf`;
  await au.storage.from("submissions").upload(path, pdf, { contentType: "application/pdf" });
  await au.from("submission_files").insert({ submission_id: sid, version_id: v.id, kind: "manuscript", storage_path: path, file_name: "manuscript.pdf", mime_type: "application/pdf", bytes: pdf.length });
  for (const [c, fn, args] of [[au, "submit_submission", { p_submission: sid }], [ed, "record_decision", { p_submission: sid, p_decision: "accept" }]]) {
    const r = await c.rpc(fn, args);
    if (r.error) throw new Error(`${fn}: ${r.error.message}`);
  }
  const { data: id, error } = await ed.rpc("publish_submission", { p_submission: sid });
  if (error) throw new Error(error.message);
  created.articles.push(id);
  return (await admin.from("articles").select("id, slug").eq("id", id).single()).data;
}

const browser = await chromium.launch();
try {
  for (const [u, roles] of [[U.author, []], [U.editor, ["editor"]], [U.r1, []], [U.r2, []]]) await mkUser(u, roles);
  const au = await apiClient(U.author);
  const ed = await apiClient(U.editor);
  const art = await publish(au, ed, `Discussion E2E: school sleep study ${stamp}`);
  const closedArt = await publish(au, ed, `Discussion E2E: withdrawn paper ${stamp}`, 2);
  await admin.from("articles").update({ withdrawn_at: new Date().toISOString(), withdrawal_note: "Test." }).eq("id", closedArt.id);
  const artUrl = `${BASE}/articles/${art.slug}`;
  check("seeded 2 papers", !!art && !!closedArt);

  // 1. Visitor
  const anonCtx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const an = await anonCtx.newPage();
  await an.goto(artUrl);
  check("discussion section for visitors", (await an.getByRole("heading", { name: /^Discussion/, level: 2 }).isVisible()) && (await an.getByText("No comments yet").isVisible()));
  check("TOC links to discussion", await an.getByRole("navigation", { name: "In this paper" }).getByRole("link", { name: "Discussion" }).isVisible());
  await an.getByRole("button", { name: /Sign in to join the discussion/ }).click();
  check("visitor: composer opens sign-in", await an.getByRole("dialog").isVisible());

  // 2. Reader posts (pending) + deletes a draft
  const r1Ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const r1 = await signIn(r1Ctx, U.r1, `/articles/${art.slug}`);
  await r1.getByLabel("Add a comment").fill(C1);
  await r1.getByRole("button", { name: "Post", exact: true }).click();
  await r1.getByText("will appear once an editor approves it").waitFor({ timeout: 15000 });
  check("reader comment posted as pending", (await status(C1)) === "pending");
  await r1.getByText(C1).waitFor({ timeout: 15000 });
  check("reader sees own pending comment with badge", await r1.getByText("Waiting for approval").first().isVisible());
  const anonHtml = await (await anonCtx.request.get(artUrl)).text();
  check("pending comment hidden from visitors", !anonHtml.includes(C1));
  const DRAFT = `Typo draft ${stamp}`;
  await r1.getByLabel("Add a comment").fill(DRAFT);
  await r1.getByRole("button", { name: "Post", exact: true }).click();
  await r1.getByText(DRAFT).waitFor({ timeout: 15000 });
  await r1.getByRole("article", { name: "Comment by Rita Reader" }).filter({ hasText: DRAFT }).getByRole("button", { name: "Delete" }).click();
  await r1.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  check("reader deletes own pending comment", !!(await poll(async () => ((await admin.from("comments").select("id").eq("body", DRAFT)).data?.length === 0 ? true : null))));
  const XSS = `<script>window.__x=1</script><b>bold ${stamp}</b>`;
  await r1.getByLabel("Add a comment").fill(XSS);
  await r1.getByRole("button", { name: "Post", exact: true }).click();
  await r1.getByText(`bold ${stamp}`, { exact: false }).waitFor({ timeout: 15000 });
  check("HTML in comments shown as text", (await r1.evaluate(() => window.__x)) === undefined && (await r1.locator("article b").count()) === 0);

  // 3. Editor queue
  const edCtx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const edp = await signIn(edCtx, U.editor, "/admin/comments");
  check("sidebar badge counts waiting comments", /[1-9]/.test((await edp.getByRole("link", { name: /Comment moderation/ }).textContent()) ?? ""));
  const card = edp.getByRole("article", { name: "Comment by Rita Reader" }).filter({ hasText: C1 });
  check("queue shows comment, email and paper", (await card.getByText(U.r1.email, { exact: false }).isVisible()) && (await card.getByRole("link", { name: /Discussion E2E: school sleep study/ }).isVisible()));
  await card.getByRole("button", { name: "Approve comment by Rita Reader" }).click();
  check("editor approves", !!(await poll(async () => ((await status(C1)) === "approved" ? true : null))));
  const xssCard = edp.getByRole("article", { name: "Comment by Rita Reader" }).filter({ hasText: `bold ${stamp}` });
  await xssCard.getByRole("button", { name: "Reject comment by Rita Reader" }).click();
  await edp.getByRole("dialog").getByLabel(/Note to the commenter/).fill("Please avoid markup.");
  await edp.getByRole("dialog").getByRole("button", { name: "Reject" }).click();
  check("editor rejects with a note", !!(await poll(async () => ((await status(XSS)) === "rejected" ? true : null))));
  await an.goto(artUrl);
  check("approved comment public", await an.getByText(C1).isVisible());
  check("rejected comment never public", !(await an.content()).includes(`bold ${stamp}`));

  // 4. Paper author replies (author badge)
  const auCtx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const ap = await signIn(auCtx, U.author, `/articles/${art.slug}`);
  await ap.getByRole("article", { name: "Comment by Rita Reader" }).filter({ hasText: C1 }).getByRole("button", { name: "Reply" }).click();
  await ap.getByLabel("Reply to Rita Reader").fill(R1);
  await ap.getByRole("button", { name: "Reply", exact: true }).last().click();
  check("author reply pending", !!(await poll(async () => ((await status(R1)) === "pending" ? true : null))));
  await edp.reload();
  await edp.getByRole("article", { name: "Comment by Ada Author" }).getByRole("button", { name: /Approve/ }).click();
  await poll(async () => ((await status(R1)) === "approved" ? true : null));
  await an.reload();
  const reply = an.getByRole("article", { name: "Comment by Ada Author" });
  check("reply shown with Author badge", (await reply.getByText(R1).isVisible()) && (await reply.getByText("Author", { exact: true }).isVisible()));
  check("comment counter", (await an.locator("#discussion").textContent())?.includes("2") ?? false);

  // 5. Report → remove with note
  const r2Ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const r2 = await signIn(r2Ctx, U.r2, `/articles/${art.slug}`);
  check("no report button on own comments (author view)", (await ap.getByRole("article", { name: "Comment by Ada Author" }).getByRole("button", { name: /Report/ }).count()) === 0);
  await r2.getByRole("button", { name: "Report comment by Rita Reader" }).click();
  await r2.getByRole("dialog").getByLabel(/Reason/).fill("Looks like spam to me");
  await r2.getByRole("dialog").getByRole("button", { name: "Send report" }).click();
  await r2.getByText("an editor will take a look").waitFor({ timeout: 15000 });
  check("report sent, button disabled", await r2.getByRole("button", { name: "Reported" }).first().isDisabled());
  await edp.goto(`${BASE}/admin/comments?tab=reported`);
  const rep = edp.getByRole("article", { name: "Comment by Rita Reader" });
  check("reported tab shows reason", (await rep.getByText("Looks like spam to me").isVisible()) && (await rep.getByText("Reported ×1").isVisible()));
  await rep.getByRole("button", { name: "Remove comment by Rita Reader" }).click();
  await edp.getByRole("dialog").getByLabel(/Note to the commenter/).fill("Removed after review: off-topic.");
  await edp.getByRole("dialog").getByRole("button", { name: "Remove" }).click();
  check("editor removes reported comment", !!(await poll(async () => ((await status(C1)) === "rejected" ? true : null))));
  await an.reload();
  check("removed comment + its replies hidden publicly", !(await an.content()).includes(C1) && !(await an.content()).includes(R1));
  await r1.reload();
  check("commenter sees note on removed comment", await r1.getByText("Removed after review: off-topic.").isVisible());

  // 6. Editor's own comment publishes immediately
  const EDC = `Editor note: data available on request. (${stamp})`;
  await edp.goto(artUrl);
  await edp.getByLabel("Add a comment").fill(EDC);
  await edp.getByRole("button", { name: "Post", exact: true }).click();
  check("editor comment auto-approved", !!(await poll(async () => ((await status(EDC)) === "approved" ? true : null))));
  await an.reload();
  check("editor badge", await an.getByRole("article", { name: "Comment by Eva Editor" }).getByText("Editor", { exact: true }).isVisible());

  // 7. Rate limit
  const r2api = await apiClient(U.r2);
  for (let i = 0; i < 5; i++) await r2api.from("comments").insert({ article_id: art.id, body: `burst ${i} ${stamp}` });
  await r2.reload();
  await r2.getByLabel("Add a comment").fill("One more");
  await r2.getByRole("button", { name: "Post", exact: true }).click();
  check("posting too quickly is refused", await r2.getByText("posting very quickly").waitFor({ timeout: 10000 }).then(() => true, () => false));

  // 8. Withdrawn paper closed
  await r1.goto(`${BASE}/articles/${closedArt.slug}`);
  check("withdrawn paper: discussion closed", (await r1.getByText("Discussion is closed").isVisible()) && (await r1.getByLabel("Add a comment").count()) === 0);
  const sneak = await (await apiClient(U.r1)).from("comments").insert({ article_id: closedArt.id, body: "Sneaky" });
  check("withdrawn paper refuses comments (DB)", !!sneak.error);

  // 9. Archive "most discussed" + homepage likes
  await an.goto(`${BASE}/archive?q=${encodeURIComponent(`Discussion E2E ${stamp}`)}&sort=discussed`);
  check("archive: most discussed first", ((await an.locator("article h3 a").first().textContent()) ?? "").includes("school sleep study"));
  await r1.goto(`${BASE}/`);
  await r1.locator("#latest-title").scrollIntoViewIfNeeded();
  const like = r1.locator(`button[aria-label="Like “Discussion E2E: school sleep study ${stamp}”"]`);
  await like.scrollIntoViewIfNeeded();
  await r1.waitForTimeout(1200); // scroll-in reveal
  await like.click();
  const target = art.id;
  check("homepage like works when signed in", !!(await poll(async () => ((await admin.from("likes").select("article_id").eq("article_id", target).eq("user_id", U.r1.id)).data?.length ? true : null))));
  await r1.reload();
  check("homepage like persists", (await r1.locator(`button[aria-label="Unlike “Discussion E2E: school sleep study ${stamp}”"]`).getAttribute("aria-pressed")) === "true");

  // 10. Phone layout
  const ph = await browser.newContext({ viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true });
  const pp = await signIn(ph, U.editor, "/admin/comments");
  for (const path of [`/articles/${art.slug}`, "/admin/comments", "/admin/comments?tab=rejected"]) {
    await pp.goto(`${BASE}${path}`);
    await pp.waitForTimeout(400);
    const w = await pp.evaluate(() => document.documentElement.scrollWidth);
    const culprit = w > 360 ? await pp.evaluate(() => { const out = []; const clipped = (el) => { for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) if (getComputedStyle(a).overflowX !== "visible") return true; return false; }; for (const el of document.querySelectorAll("body *")) { const r = el.getBoundingClientRect(); if (r.right > 362 && r.width > 0 && !clipped(el)) out.push(el.tagName + "." + String(el.className).slice(0, 80) + " w=" + Math.round(r.width)); } return out.slice(0, 4).join(" | "); }) : "";
    check(`360px ${path.replace(art.slug, ":slug")}: no horizontal scroll`, w <= 360, `${w}px ${culprit}`);
  }
  await pp.goto(artUrl);
  await pp.locator("#discussion").scrollIntoViewIfNeeded();
  await pp.screenshot({ path: "e2e-discussion-360.png" });
  await an.screenshot({ path: "e2e-discussion.png", fullPage: true });
  await edp.goto(`${BASE}/admin/comments?tab=rejected`);
  await edp.screenshot({ path: "e2e-moderation.png", fullPage: true });
  await ph.close();
} catch (e) {
  check("unexpected error", false, e.message.split("\n")[0]);
} finally {
  const ids = created.articles.length ? created.articles : ["00000000-0000-0000-0000-000000000000"];
  await admin.from("likes").delete().in("article_id", ids);
  await admin.from("comments").delete().in("article_id", ids);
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
  const { count } = await admin.from("comments").select("id", { count: "exact", head: true }).in("article_id", ids);
  check("cleanup removed test data", (count ?? 0) === 0);
  // Notifications triggered by this run (recorded in email_outbox; the test server runs with EMAIL_DISABLED=true).
  await new Promise((r) => setTimeout(r, 1500));
  await admin.from("email_outbox").delete().gte("created_at", new Date(stamp - 5000).toISOString());
  await browser.close();
}
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
