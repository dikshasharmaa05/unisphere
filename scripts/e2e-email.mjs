/**
 * Live Phase 10 test: notification emails (recorded in email_outbox; the test server runs
 * with EMAIL_DISABLED=true so nothing is delivered).
 * Submit (UI) → author + editor emails → reviewer invitation (no author names) → review
 * submitted → decision → published → comment approved / reply (opt-out respected) →
 * change request → declined → dedupe, Email log page with preview, account settings, 360px.
 *
 *   node --env-file=.env.local scripts/e2e-email.mjs   (app running on BASE_URL with EMAIL_DISABLED=true)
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
const U = { author: mk("author", "Ada Author"), editor: mk("editor", "Eva Editor"), reviewer: mk("reviewer", "Rex Reviewer"), reader: mk("reader", "Rita Reader") };
const TITLE = `Email E2E: sleep and memory ${stamp}`;
const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
};
const created = { users: [], submission: null };
const pdf = Buffer.from("%PDF-1.4\n%%EOF\n");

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
/** Wait for an outbox row to `to` with `template`. */
async function mail(to, template, ms = 15000) {
  const t = Date.now();
  while (Date.now() - t < ms) {
    const { data } = await admin.from("email_outbox").select("*").eq("to_email", to).eq("template", template).gte("created_at", new Date(stamp - 5000).toISOString());
    if (data?.length) return data;
    await new Promise((r) => setTimeout(r, 400));
  }
  return [];
}

const browser = await chromium.launch();
try {
  for (const [u, roles] of [[U.author, []], [U.editor, ["editor"]], [U.reviewer, ["reviewer"]], [U.reader, []]]) await mkUser(u, roles);
  const health = await (await fetch(`${BASE}/api/health`)).json();
  check("health reports email not configured (test server)", health.email === "not_configured");

  // 1. Submit through the wizard (step 4)
  const au = await apiClient(U.author);
  const { data: subId } = await au.rpc("create_submission_draft", { p_discipline_id: 1 });
  created.submission = subId;
  const { data: v1 } = await au.from("submission_versions").select("id").eq("submission_id", subId).single();
  await au.from("submission_versions").update({ title: TITLE, abstract: "A study of how sleep shapes memory consolidation in secondary-school students over a full term." }).eq("id", v1.id);
  const path = `${subId}/${v1.id}/manuscript.pdf`;
  await au.storage.from("submissions").upload(path, pdf, { contentType: "application/pdf" });
  await au.from("submission_files").insert({ submission_id: subId, version_id: v1.id, kind: "manuscript", storage_path: path, file_name: "manuscript.pdf", mime_type: "application/pdf", bytes: pdf.length });
  const auCtx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const ap = await signIn(auCtx, U.author, `/submit/${subId}`);
  await ap.goto(`${BASE}/submit/${subId}?step=4`);
  await ap.getByLabel(/This work is original/).check();
  await ap.getByLabel(/changes are made by request/).check();
  await ap.getByRole("button", { name: /Submit for review/ }).click();
  await ap.getByRole("heading", { name: "Submitted for review" }).waitFor({ timeout: 20000 });
  const received = await mail(U.author.email, "submission.received");
  check("author: submission received", received.length === 1 && received[0].subject === `Submission received: ${TITLE}` && received[0].status === "logged");
  check("email body links to the dashboard", received[0]?.body_html.includes(`/dashboard/submissions/${subId}`) && received[0]?.body_text.includes("Track your submission"));
  const edNew = await mail(U.editor.email, "editor.new_submission");
  check("editor: new submission alert", edNew.length === 1 && /^New submission: /.test(edNew[0].subject));
  check("author not alerted as editor", (await mail(U.author.email, "editor.new_submission", 1500)).length === 0);

  // 2. Editor assigns reviewer (desk UI)
  const edCtx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const ed = await signIn(edCtx, U.editor, "/admin");
  await ed.goto(`${BASE}/admin?id=${subId}`);
  const panel = ed.getByRole("region", { name: "Submission detail" });
  await panel.getByRole("button", { name: "Start editorial check" }).click();
  await panel.getByRole("button", { name: "+ Assign reviewer" }).waitFor({ timeout: 15000 });
  await panel.getByRole("button", { name: "+ Assign reviewer" }).click();
  const dlg = ed.getByRole("dialog");
  await dlg.getByLabel("Search").fill("Rex");
  await dlg.getByRole("radio", { name: /Rex Reviewer/ }).check();
  await dlg.getByRole("button", { name: "Assign reviewer" }).click();
  const inv = await mail(U.reviewer.email, "review.assigned");
  check("reviewer: invitation with link", inv.length === 1 && inv[0].subject === `Review invitation: ${TITLE}` && /\/review\/[0-9a-f-]{36}/.test(inv[0].body_text));
  check("double-blind: invitation has no author names", !!inv[0] && !inv[0].body_text.includes("Ada Author") && !inv[0].body_html.includes("Ada Author") && inv[0].body_text.includes("double-blind"));

  // 3. Reviewer submits (UI)
  const rvCtx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const rv = await signIn(rvCtx, U.reviewer, "/review");
  await rv.getByRole("link", { name: new RegExp(TITLE.slice(0, 20)) }).click();
  await rv.waitForURL(/\/review\/[0-9a-f-]{36}/);
  await rv.getByRole("radio", { name: /Minor revision/ }).check();
  await rv.getByLabel("Comments for the author").fill("Clear and well designed. Please add a limitations section.");
  await rv.getByRole("button", { name: "Submit review" }).click();
  await rv.getByRole("dialog").getByRole("button", { name: "Submit review" }).click();
  await rv.getByText(/Review submitted/).waitFor({ timeout: 15000 });
  const revDone = await mail(U.editor.email, "editor.review_submitted");
  check("editor: review submitted (recommendation)", revDone.length === 1 && revDone[0].body_text.includes("Minor revision"));

  // 4. Decision + publish (desk UI)
  await ed.goto(`${BASE}/admin?id=${subId}`);
  await panel.getByLabel("Note to author").fill(`Lovely work — accepted. (${stamp})`);
  await panel.getByRole("button", { name: "Approve" }).click();
  await ed.getByRole("dialog").getByRole("button", { name: "Accept" }).click();
  const dec = await mail(U.author.email, "decision.accept");
  check("author: accepted, with the editor's note", dec.length === 1 && dec[0].subject === `Accepted: ${TITLE}` && dec[0].body_text.includes(`Lovely work — accepted. (${stamp})`) && dec[0].body_text.includes("reviewers stay anonymous"));
  check("no reviewer identity in the decision email", !!dec[0] && !dec[0].body_text.includes("Rex Reviewer"));
  await ed.goto(`${BASE}/admin?id=${subId}`);
  await panel.getByRole("button", { name: "Publish article" }).click();
  await ed.getByRole("dialog").getByRole("button", { name: "Publish" }).click();
  const pub = await mail(U.author.email, "article.published");
  const { data: art } = await admin.from("articles").select("id, slug").eq("submission_id", subId).maybeSingle();
  check("author: published, with the article link", pub.length === 1 && !!art && pub[0].body_text.includes(`/articles/${art.slug}`));

  // 5. Discussion: opt-out respected
  const rdCtx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const rd = await signIn(rdCtx, U.reader, "/account");
  await rd.getByRole("checkbox", { name: /Discussion/ }).uncheck();
  await rd.getByText("Notification settings saved.").waitFor({ timeout: 10000 });
  check("reader turned off discussion emails", (await admin.from("profiles").select("notify_comments").eq("id", U.reader.id).single()).data.notify_comments === false);
  const artUrl = `${BASE}/articles/${art.slug}`;
  await ap.goto(artUrl);
  const AC = `Author note: data on request. (${stamp})`;
  await ap.getByLabel("Add a comment").fill(AC);
  await ap.getByRole("button", { name: "Post", exact: true }).click();
  await ap.getByText("will appear once an editor approves it").waitFor({ timeout: 15000 });
  await ed.goto(`${BASE}/admin/comments`);
  await ed.getByRole("button", { name: "Approve comment by Ada Author" }).click();
  const apr = await mail(U.author.email, "comment.approved");
  check("commenter: comment approved", apr.length === 1 && apr[0].status === "logged" && apr[0].body_text.includes(AC));
  await rd.goto(artUrl);
  await rd.getByRole("article", { name: "Comment by Ada Author" }).getByRole("button", { name: "Reply" }).click();
  await rd.getByLabel("Reply to Ada Author").fill(`Thanks for sharing! (${stamp})`);
  await rd.getByRole("button", { name: "Reply", exact: true }).last().click();
  await rd.getByText("will appear once an editor approves it").waitFor({ timeout: 15000 });
  await ed.goto(`${BASE}/admin/comments`);
  await ed.getByRole("button", { name: "Approve comment by Rita Reader" }).click();
  const reply = await mail(U.author.email, "comment.reply");
  check("parent commenter: reply notification", reply.length === 1 && reply[0].subject === "Rita Reader replied to your comment");
  const skipped = await mail(U.reader.email, "comment.approved");
  check("opted-out reader: recorded as skipped", skipped.length === 1 && skipped[0].status === "skipped");

  // 6. Change request → declined
  await ap.goto(artUrl);
  await ap.getByRole("button", { name: "Request a change" }).click();
  await ap.getByRole("dialog").getByLabel("Reason").fill("The abstract says days instead of weeks.");
  await ap.getByRole("dialog").getByLabel("Proposed changes").fill("Abstract: “days” → “weeks”.");
  await ap.getByRole("dialog").getByRole("button", { name: "Send request" }).click();
  await ap.getByText("Request sent.").waitFor({ timeout: 15000 });
  const crNew = await mail(U.editor.email, "editor.change_request");
  check("editor: change request alert", crNew.length === 1 && crNew[0].body_text.includes("days instead of weeks"));
  await ed.goto(`${BASE}/admin/change-requests`);
  await ed.getByRole("button", { name: "Decline…" }).click();
  await ed.getByRole("dialog").getByLabel("Note to the author").fill("Already correct in the published PDF.");
  await ed.getByRole("dialog").getByRole("button", { name: "Decline" }).click();
  const crDec = await mail(U.author.email, "change_request.declined");
  check("requester: declined with note", crDec.length === 1 && crDec[0].body_text.includes("Already correct in the published PDF."));

  // 7. Dedupe + statuses
  const { data: all } = await admin.from("email_outbox").select("status, template, to_email").gte("created_at", new Date(stamp - 5000).toISOString()).like("to_email", "%unisphere-e2e.invalid");
  check("each event emailed once", (all ?? []).filter((r) => r.template === "decision.accept").length === 1 && (all ?? []).filter((r) => r.template === "submission.received").length === 1);
  check("nothing failed; nothing delivered", (all ?? []).every((r) => r.status === "logged" || r.status === "skipped"), `${(all ?? []).length} emails`);

  // 8. Email log page
  await ed.goto(`${BASE}/admin/emails`);
  check("email log: not-configured banner", await ed.getByText("Sending isn’t set up yet.").isVisible());
  await ed.getByRole("button", { name: `Preview email: Accepted: ${TITLE}` }).first().click();
  const frame = ed.frameLocator('iframe[title="Email preview"]');
  check("email log: preview renders the email", await frame.getByText("Your manuscript has been accepted").isVisible());
  await ed.getByRole("dialog").screenshot({ path: "e2e-email-preview.png" });
  await ed.keyboard.press("Escape");
  await ed.goto(`${BASE}/admin/emails?status=skipped`);
  check("email log: filter by status", await ed.getByText(U.reader.email, { exact: false }).first().isVisible());
  const rdApi = await apiClient(U.reader);
  check("readers can't read the email log", ((await rdApi.from("email_outbox").select("id")).data ?? []).length === 0);
  await rd.goto(`${BASE}/admin/emails`);
  check("readers blocked from the email log page", /\/forbidden|\/sign-in/.test(rd.url()));

  // 9. Phone layout
  const ph = await browser.newContext({ viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true });
  const pe = await signIn(ph, U.editor, "/admin/emails");
  for (const p of ["/admin/emails", "/account"]) {
    await pe.goto(`${BASE}${p}`);
    await pe.waitForTimeout(400);
    const w = await pe.evaluate(() => document.documentElement.scrollWidth);
    check(`360px ${p}: no horizontal scroll`, w <= 360, `${w}px`);
  }
  await ed.goto(`${BASE}/admin/emails`);
  await ed.screenshot({ path: "e2e-email-log.png", fullPage: true });
  await ph.close();
} catch (e) {
  check("unexpected error", false, e.message.split("\n")[0]);
} finally {
  if (created.submission) {
    const id = created.submission;
    const { data: arts } = await admin.from("articles").select("id").eq("submission_id", id);
    for (const a of arts ?? []) {
      await admin.from("comments").delete().eq("article_id", a.id);
      await admin.from("change_requests").delete().eq("article_id", a.id);
    }
    await admin.from("articles").delete().eq("submission_id", id);
    const { data: vers } = await admin.from("submission_versions").select("id").eq("submission_id", id);
    for (const v of vers ?? []) {
      const { data: o } = await admin.storage.from("submissions").list(`${id}/${v.id}`);
      if (o?.length) await admin.storage.from("submissions").remove(o.map((x) => `${id}/${v.id}/${x.name}`));
    }
    await admin.from("submissions").update({ current_version_id: null }).eq("id", id);
    await admin.from("reviews").delete().eq("submission_id", id);
    await admin.from("submissions").delete().eq("id", id);
  }
  for (const id of created.users) await admin.auth.admin.deleteUser(id);
  // Notifications triggered by this run (recorded in email_outbox; the test server runs with EMAIL_DISABLED=true).
  await new Promise((r) => setTimeout(r, 1500));
  await admin.from("email_outbox").delete().gte("created_at", new Date(stamp - 5000).toISOString());
  const { count } = await admin.from("email_outbox").select("id", { count: "exact", head: true }).like("to_email", `%${stamp}%`);
  check("cleanup removed test data", (count ?? 0) === 0);
  await browser.close();
}
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
