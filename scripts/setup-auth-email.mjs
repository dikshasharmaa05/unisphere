/**
 * Switch Supabase Auth emails (confirm sign-up, reset password) from the built-in
 * mailer to Resend SMTP, and apply the branded templates in supabase/templates/.
 * Run once after the Resend domain is verified.
 *
 *   RESEND_API_KEY=re_… EMAIL_FROM="Unisphere <no-reply@journal.example>" \
 *   SUPABASE_ACCESS_TOKEN=sbp_… node scripts/setup-auth-email.mjs [--dry-run]
 *
 * In the Claude Code sandbox the access token is injected by the network proxy, so
 * SUPABASE_ACCESS_TOKEN can be omitted there. Never prints secrets.
 */
import { readFileSync } from "node:fs";

const REF = process.env.SUPABASE_PROJECT_REF ?? "fgulzbqyiuolxfzdmdnm";
const dry = process.argv.includes("--dry-run");
const key = process.env.RESEND_API_KEY?.trim();
const from = process.env.EMAIL_FROM?.trim().replace(/^(['"])(.*)\1$/, "$2");
const m = from?.match(/^\s*(.*?)\s*<([^>]+)>\s*$/);
const senderName = m ? m[1] : "Unisphere";
const senderEmail = m ? m[2] : from;
if (!key || !senderEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(senderEmail) || /@example\./.test(senderEmail)) {
  console.error("Set RESEND_API_KEY and EMAIL_FROM (a verified Resend domain), e.g. EMAIL_FROM=\"Unisphere <no-reply@journal.example>\".");
  process.exit(1);
}

const tpl = (f) => readFileSync(new URL(`../supabase/templates/${f}`, import.meta.url), "utf8");
const body = {
  external_email_enabled: true,
  smtp_admin_email: senderEmail,
  smtp_sender_name: senderName,
  smtp_host: "smtp.resend.com",
  smtp_port: "465",
  smtp_user: "resend",
  smtp_pass: key,
  smtp_max_frequency: 30,
  rate_limit_email_sent: 100,
  mailer_subjects_confirmation: "Confirm your Unisphere account",
  mailer_templates_confirmation_content: tpl("confirmation.html"),
  mailer_subjects_recovery: "Reset your Unisphere password",
  mailer_templates_recovery_content: tpl("recovery.html"),
};

console.log(`Project ${REF}: SMTP smtp.resend.com:465 as "${senderName}" <${senderEmail}>, templates: confirmation, recovery`);
if (dry) {
  console.log("Dry run — fields:", Object.keys(body).join(", "));
  process.exit(0);
}
const token = process.env.SUPABASE_ACCESS_TOKEN ?? "proxy-injected";
const res = await fetch(`https://api.supabase.com/v1/projects/${REF}/config/auth`, {
  method: "PATCH",
  headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
  body: JSON.stringify(body),
});
const text = await res.text();
if (!res.ok) {
  console.error(`Failed (${res.status}): ${text.slice(0, 300)}`);
  process.exit(1);
}
const cfg = JSON.parse(text);
console.log(`Done. smtp_host=${cfg.smtp_host} sender=${cfg.smtp_admin_email} templates applied=${!!cfg.mailer_templates_confirmation_content}`);
