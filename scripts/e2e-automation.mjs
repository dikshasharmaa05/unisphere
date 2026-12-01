/**
 * Live Phase 12 test: email automation. Needs the app running with EMAIL_DISABLED=true and
 * CRON_SECRET=e2e-cron-secret (emails are recorded in email_outbox, never delivered).
 * Visitor double opt-in → member newsletter + reminder settings → welcome email → new-paper
 * alert on publish → reviewer / revision reminders + editor digest via "Run now" → unsubscribe
 * (page + RFC 8058 one-click) → campaign: test, send now, schedule → cron auth → access → 360px.
 *
 *   node --env-file=.env.local scripts/e2e-automation.mjs
 */
import { createClient } from "@supabase/supabase-js";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const CRON = process.env.CRON_SECRET_E2E ?? "e2e-cron-secret";
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const admin = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

const stamp = Date.now();
const since = new Date(stamp - 5000).toISOString();
const mk = (r, name) => ({ email: `e2e.${r}.${stamp}@unisphere-e2e.invalid`, password: `${r}-${stamp}-Pw`, name });
const U = { author: mk("author", "Ada Author"), boss: mk("boss", "Abe Admin"), reviewer: mk("reviewer", "Rex Reviewer"), reader: mk("reader", "Rita Reader"), newbie: mk("newbie", "Nina New") };
const VISITOR = `e2e.visitor.${stamp}@unisphere-e2e.invalid`;
const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
};
const created = { users: [], submissions: [], articles: [], settings: null };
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
  await p.waitForURL((x) => x.pathname === next.split("#")[0], { timeout: 20000 });
  return p;
}
async function mail(to, template, ms = 15000) {
  const t = Date.now();
  while (Date.now() - t < ms) {
    const { data } = await admin.from("email_outbox").select("*").eq("to_email", to).like("template", template).gte("created_at", since);
    if (data?.length) return data;
    await new Promise((r) => setTimeout(r, 400));
  }
  return [];
}
const linkIn = (text, path) => text.match(new RegExp(`https?://[^\\s]+${path.replace(/\//g, "\\/")}[^\\s]*`))?.[0];
async function draftAndSubmit(au, title) {
  const { data: sid } = await au.rpc("create_submission_draft", { p_discipline_id: 1 });
  created.submissions.push(sid);
  const { data: v } = await au.from("submission_versions").select("id").eq("submission_id", sid).single();
  await au.from("submission_versions").update({ title, abstract: `${title}. An abstract long enough to pass the submission checks for the automation test.` }).eq("id", v.id);
  const path = `${sid}/${v.id}/manuscript.pdf`;
  await au.storage.from("submissions").upload(path, pdf, { contentType: "application/pdf" });
  await au.from("submission_files").insert({ submission_id: sid, version_id: v.id, kind: "manuscript", storage_path: path, file_name: "manuscript.pdf", mime_type: "application/pdf", bytes: pdf.length });
  const r = await au.rpc("submit_submission", { p_submission: sid });
  if (r.error) throw new Error(r.error.message);
  return sid;
}

const browser = await chromium.launch();
try {
  for (const [u, roles] of [[U.author, []], [U.boss, ["admin"]], [U.reviewer, ["reviewer"]], [U.reader, []]]) await mkUser(u, roles);
  created.settings = (await admin.from("site_settings").select("value").eq("key", "automation").single()).data.value;
  const au = await apiClient(U.author);
  const boss = await apiClient(U.boss);

  // 1. Visitor double opt-in
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const p = await ctx.newPage();
  await p.goto(`${BASE}/about`);
  await p.getByLabel("Email address").fill(VISITOR);
  await p.getByLabel("How often").selectOption("weekly");
  await p.getByRole("button", { name: "Subscribe" }).click();
  await p.getByText("check your inbox").waitFor({ timeout: 15000 });
  check("visitor subscribes → pending", (await admin.from("newsletter_subscribers").select("status").eq("email", VISITOR).single()).data?.status === "pending");
  const conf = await mail(VISITOR, "newsletter.confirm");
  const confirmUrl = conf[0] && linkIn(conf[0].body_text, "/newsletter/confirm");
  check("confirmation email with signed link", !!confirmUrl);
  await p.goto(confirmUrl.replace(/^https?:\/\/[^/]+/, BASE));
  check("confirm page → active", (await p.getByRole("heading", { name: "You’re subscribed" }).isVisible()) && (await admin.from("newsletter_subscribers").select("status").eq("email", VISITOR).single()).data?.status === "active");
  await p.goto(`${BASE}/newsletter/confirm?t=bogus.token`);
  check("tampered confirm link rejected", await p.getByRole("heading", { name: "This link didn’t work" }).isVisible());
  await p.goto(`${BASE}/about`);
  await p.getByLabel("Email address").fill(VISITOR);
  await p.getByRole("button", { name: "Subscribe" }).click();
  check("subscribing twice is harmless", await p.getByText("You’re already subscribed.").waitFor({ timeout: 10000 }).then(() => true, () => false));

  // 2. Member settings
  const rdCtx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const rd = await signIn(rdCtx, U.reader, "/account");
  await rd.getByLabel("Newsletter").selectOption("immediate");
  await rd.getByText("Email settings saved.").waitFor({ timeout: 10000 });
  const { data: rsub } = await admin.from("newsletter_subscribers").select("status, frequency, user_id").eq("email", U.reader.email).single();
  check("member subscribes without double opt-in", rsub?.status === "active" && rsub.frequency === "immediate" && rsub.user_id === U.reader.id);

  // 3. Welcome email via the real verification link
  const { data: gl, error: glErr } = await admin.auth.admin.generateLink({ type: "signup", email: U.newbie.email, password: U.newbie.password, options: { data: { full_name: U.newbie.name } } });
  if (glErr) throw glErr;
  created.users.push(gl.user.id);
  const nb = await (await browser.newContext()).newPage();
  await nb.goto(`${BASE}/auth/callback?token_hash=${gl.properties.hashed_token}&type=signup&next=/account`);
  await nb.waitForURL(/\/account/, { timeout: 20000 });
  const wel = await mail(U.newbie.email, "welcome");
  check("welcome email after verifying", wel.length === 1 && wel[0].subject === "Welcome to Unisphere");

  // 4. Publish → new-paper alert to "immediate" subscribers
  const sid = await draftAndSubmit(au, `Automation E2E: tidal study ${stamp}`);
  await boss.rpc("record_decision", { p_submission: sid, p_decision: "accept" });
  const bossCtx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const bp = await signIn(bossCtx, U.boss, "/admin");
  await bp.goto(`${BASE}/admin?id=${sid}`);
  await bp.getByRole("region", { name: "Submission detail" }).getByRole("button", { name: "Publish article" }).click();
  await bp.getByRole("dialog").getByRole("button", { name: "Publish" }).click();
  const alert = await mail(U.reader.email, "newsletter.paper");
  const { data: art } = await admin.from("articles").select("id, slug").eq("submission_id", sid).maybeSingle();
  if (art) created.articles.push(art.id);
  check("new-paper alert queued for immediate subscribers", alert.length === 1 && alert[0].kind === "bulk" && alert[0].body_text.includes(`/articles/${art?.slug}`));
  check("bulk mail carries List-Unsubscribe headers", !!alert[0]?.headers?.["List-Unsubscribe"]?.includes("/api/unsubscribe") && alert[0]?.headers?.["List-Unsubscribe-Post"] === "List-Unsubscribe=One-Click");
  check("weekly subscriber not sent an instant alert", (await mail(VISITOR, "newsletter.paper", 1500)).length === 0);

  // 5. Reminders + editor digest via Run now
  const sid2 = await draftAndSubmit(au, `Automation E2E: needs review ${stamp}`);
  const due = new Date(Date.now() + 2 * 86400000).toISOString();
  const asg = await boss.rpc("assign_reviewer", { p_submission: sid2, p_reviewer: U.reviewer.id, p_due_at: due });
  check("reviewer assigned (due in 2 days)", !asg.error, asg.error?.message ?? "");
  const sid3 = await draftAndSubmit(au, `Automation E2E: needs revision ${stamp}`);
  await boss.rpc("record_decision", { p_submission: sid3, p_decision: "revise", p_note: "Please clarify the method." });
  await admin.from("submissions").update({ decided_at: new Date(Date.now() - 8 * 86400000).toISOString() }).eq("id", sid3);
  await bp.goto(`${BASE}/admin/automation`);
  await bp.getByLabel("Editor digest day").selectOption(String(new Date().getUTCDay()));
  await bp.getByRole("button", { name: "Save settings" }).click();
  await bp.getByText("Automation settings saved.").waitFor({ timeout: 10000 });
  await bp.getByRole("button", { name: "Run now" }).click();
  await bp.getByText(/Run complete/).waitFor({ timeout: 60000 });
  const rr = await mail(U.reviewer.email, "reminder.review");
  check("reviewer reminder (due soon), no author names", rr.length === 1 && /^Review due /.test(rr[0].subject) && !rr[0].body_text.includes("Ada Author"));
  const rv = await mail(U.author.email, "reminder.revision");
  check("revision reminder after 7 days", rv.length === 1 && rv[0].body_text.includes("7 days ago") && rv[0].subject.includes("needs revision"));
  const dg = await mail(U.boss.email, "editor.digest");
  check("weekly editor digest", dg.length === 1 && dg[0].body_text.includes("In peer review"));
  await bp.getByRole("button", { name: "Run now" }).click();
  await bp.getByText(/Run complete/).waitFor({ timeout: 60000 });
  await new Promise((r) => setTimeout(r, 1500));
  check("running again sends nothing twice", (await mail(U.reviewer.email, "reminder.review", 500)).length === 1 && (await mail(U.boss.email, "editor.digest", 500)).length === 1);
  check("last run recorded", !!(await admin.from("site_settings").select("value").eq("key", "automation_last_run").single()).data.value?.at);

  // 6. Unsubscribe: page (button) and one-click POST
  const unsubUrl = linkIn(alert[0].body_text, "/unsubscribe");
  await p.goto(unsubUrl.replace(/^https?:\/\/[^/]+/, BASE));
  check("unsubscribe page doesn't act on load", (await admin.from("newsletter_subscribers").select("status").eq("email", U.reader.email).single()).data.status === "active");
  await p.getByRole("button", { name: "Unsubscribe" }).click();
  await p.getByText("You’re unsubscribed from the newsletter.").waitFor({ timeout: 10000 });
  check("unsubscribe via page", (await admin.from("newsletter_subscribers").select("status").eq("email", U.reader.email).single()).data.status === "unsubscribed");
  const oneClick = rv[0].headers?.["List-Unsubscribe"]?.match(/<([^>]+\/api\/unsubscribe[^>]+)>/)?.[1] ?? linkIn(rv[0].body_text, "/unsubscribe")?.replace("/unsubscribe?", "/api/unsubscribe?");
  const oc = await fetch(oneClick.replace(/^https?:\/\/[^/]+/, BASE), { method: "POST", body: "List-Unsubscribe=One-Click", headers: { "Content-Type": "application/x-www-form-urlencoded" } });
  check("one-click unsubscribe (RFC 8058) turns reminders off", oc.status === 200 && (await admin.from("profiles").select("notify_reminders").eq("id", U.author.id).single()).data.notify_reminders === false);
  const bad = await fetch(`${BASE}/api/unsubscribe?k=sub&t=${encodeURIComponent("00000000-0000-0000-0000-000000000000.forged")}`, { method: "POST" });
  check("forged unsubscribe token rejected", bad.status === 400);

  // 7. Campaigns
  await bp.goto(`${BASE}/admin/automation`);
  await bp.getByRole("button", { name: "+ New campaign" }).click();
  await bp.waitForURL(/\/admin\/automation\/campaigns\/[0-9a-f-]{36}/, { timeout: 15000 });
  const campId = bp.url().split("/").pop();
  await bp.getByLabel("Subject").fill(`Call for papers ${stamp}`);
  await bp.getByLabel("Message").fill("We invite submissions for Volume 2.\n\nDeadline: [date].");
  await bp.getByLabel("Button label (optional)").fill("Submit your paper");
  await bp.getByLabel("Button link").fill("/submit");
  await bp.getByLabel("Audience").selectOption("subscribers");
  await bp.getByText(/recipients? \(people who opted out are excluded\)/).waitFor({ timeout: 10000 });
  check("live preview renders the campaign", await bp.frameLocator('iframe[title="Campaign preview"]').getByText(`Call for papers ${stamp}`).first().isVisible());
  await bp.getByRole("button", { name: "Send me a test" }).click();
  await bp.getByText(/Test sent to/).waitFor({ timeout: 15000 });
  check("test email to the editor", (await mail(U.boss.email, "campaign.test")).length === 1);
  await bp.getByRole("button", { name: "Send now…" }).click();
  await bp.getByRole("dialog").getByRole("button", { name: "Send now" }).click();
  await bp.getByText(/Sending to \d+ recipient/).waitFor({ timeout: 20000 });
  const cv = await mail(VISITOR, "campaign");
  check("campaign reaches active subscribers, with unsubscribe link", cv.length === 1 && cv[0].body_text.includes("Unsubscribe from the newsletter") && cv[0].body_text.includes("/submit"));
  check("unsubscribed member excluded", (await mail(U.reader.email, "campaign", 1500)).length === 0);
  const { data: camp } = await admin.from("campaigns").select("status, recipients").eq("id", campId).single();
  check("campaign marked sent", camp.status === "sent" && camp.recipients >= 1);
  const { data: c2 } = await boss.from("campaigns").insert({ name: `Scheduled ${stamp}`, subject: `Scheduled news ${stamp}`, body: "Hello subscribers.", audience: "subscribers", status: "scheduled", scheduled_at: new Date(Date.now() - 60000).toISOString() }).select("id").single();
  await bp.goto(`${BASE}/admin/automation`);
  await bp.getByRole("button", { name: "Run now" }).click();
  await bp.getByText(/Run complete/).waitFor({ timeout: 60000 });
  check("scheduled campaign sent by the daily run", (await admin.from("campaigns").select("status").eq("id", c2.id).single()).data.status === "sent" && (await mail(VISITOR, "campaign", 5000)).length === 2);

  // 8. Cron endpoint + access
  check("cron without secret → 401", (await fetch(`${BASE}/api/cron/automation`)).status === 401);
  const cr = await fetch(`${BASE}/api/cron/automation`, { headers: { Authorization: `Bearer ${CRON}` } });
  check("cron with secret runs", cr.status === 200 && (await cr.json()).ok === true);
  await rd.goto(`${BASE}/admin/automation`);
  check("readers blocked from Automation", /\/forbidden/.test(rd.url()));
  const rdApi = await apiClient(U.reader);
  check("readers can't read campaigns or other subscribers", ((await rdApi.from("campaigns").select("id")).data ?? []).length === 0 && ((await rdApi.from("newsletter_subscribers").select("email")).data ?? []).every((r) => r.email === U.reader.email));

  // 9. Phone
  const ph = await browser.newContext({ viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true });
  const pp = await signIn(ph, U.boss, "/admin/automation");
  for (const path of ["/admin/automation", `/admin/automation/campaigns/${campId}`, "/unsubscribe?k=sub&t=x", "/account"]) {
    await pp.goto(`${BASE}${path}`);
    await pp.waitForTimeout(400);
    const w = await pp.evaluate(() => document.documentElement.scrollWidth);
    check(`360px ${path.replace(campId, ":id")}: no horizontal scroll`, w <= 360, `${w}px`);
  }
  await bp.goto(`${BASE}/admin/automation`);
  await bp.screenshot({ path: "e2e-automation.png", fullPage: true });
  await bp.goto(`${BASE}/admin/automation/campaigns/${campId}`);
  await bp.screenshot({ path: "e2e-campaign.png", fullPage: true });
  await ph.close();
} catch (e) {
  check("unexpected error", false, e.message.split("\n")[0]);
} finally {
  if (created.settings) await admin.from("site_settings").update({ value: created.settings }).eq("key", "automation");
  await admin.from("campaigns").delete().in("created_by", created.users.length ? created.users : ["00000000-0000-0000-0000-000000000000"]);
  await admin.from("newsletter_subscribers").delete().like("email", `%${stamp}%`);
  for (const id of created.submissions) {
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
  await admin.from("email_outbox").delete().gte("created_at", since);
  await admin.from("site_settings").update({ value: null }).eq("key", "automation_last_run");
  const { count } = await admin.from("newsletter_subscribers").select("id", { count: "exact", head: true }).like("email", `%${stamp}%`);
  check("cleanup removed test data", (count ?? 0) === 0);
  await browser.close();
}
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
