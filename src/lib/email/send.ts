import "server-only";
import { journal } from "@/config/journal";
import { createAdminClient } from "@/lib/supabase/server";
import type { Email } from "./templates";

const clean = (v: string | undefined) => v?.trim().replace(/^(['"])(.*)\1$/, "$2").trim() || undefined;

/** Resend settings, or null when email sending isn't set up (emails are then only logged). */
export function emailConfig(): { apiKey: string; from: string; replyTo: string | null } | null {
  const apiKey = clean(process.env.RESEND_API_KEY);
  const from = clean(process.env.EMAIL_FROM);
  if (!apiKey || !from || clean(process.env.EMAIL_DISABLED) === "true") return null;
  // "Name <addr@domain>" or "addr@domain"; the placeholder domain counts as not configured.
  const addr = from.match(/<([^>]+)>/)?.[1] ?? from;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(addr) || /@example\.(org|com)$/i.test(addr)) return null;
  const reply = journal.editorialEmail.startsWith("[") ? null : journal.editorialEmail;
  return { apiKey, from, replyTo: reply };
}
export const isEmailConfigured = () => emailConfig() !== null;

/** Addresses we never deliver to (test accounts, reserved domains). */
const undeliverable = (to: string) => /@([a-z0-9-]+\.)*(invalid|test|example|localhost)$/i.test(to) || /@example\.(org|com|net)$/i.test(to);

export type Outgoing = {
  to: string;
  toUser?: string | null;
  template: string;
  email: Email;
  /** Same key → sent at most once (e.g. `decision:<id>`). */
  dedupeKey: string;
  /** Optional mail the recipient can turn off. Essential mail (submissions, decisions, reviews) omits this. */
  preference?: "notify_comments" | "notify_editorial";
};

/**
 * Record the email in email_outbox, then deliver it through Resend if configured.
 * Never throws — a failed email must not break the action that triggered it.
 */
export async function sendEmail(m: Outgoing): Promise<void> {
  try {
    const db = createAdminClient();
    let status: "queued" | "logged" | "skipped" = emailConfig() ? "queued" : "logged";
    let error: string | null = null;
    if (m.preference && m.toUser) {
      const { data: p } = await db.from("profiles").select("notify_comments, notify_editorial").eq("id", m.toUser).maybeSingle();
      if (p && p[m.preference] === false) {
        status = "skipped";
        error = "Recipient turned this notification off.";
      }
    }
    if (status === "queued" && undeliverable(m.to)) {
      status = "skipped";
      error = "Test or reserved address — not delivered.";
    }
    const { data: row, error: insErr } = await db
      .from("email_outbox")
      .upsert(
        { to_email: m.to, to_user: m.toUser ?? null, template: m.template, subject: m.email.subject, body_html: m.email.html, body_text: m.email.text, dedupe_key: m.dedupeKey, status, error },
        { onConflict: "dedupe_key", ignoreDuplicates: true },
      )
      .select("id")
      .maybeSingle();
    if (insErr) throw insErr;
    if (!row || status !== "queued") return; // duplicate, logged-only, or skipped
    await deliver(row.id);
  } catch (e) {
    console.error("[email] could not record/send", m.template, e instanceof Error ? e.message : e);
  }
}

/** Send one queued/failed outbox row through Resend. */
export async function deliver(id: string): Promise<boolean> {
  const cfg = emailConfig();
  if (!cfg) return false;
  const db = createAdminClient();
  const { data: m } = await db.from("email_outbox").select("id, to_email, subject, body_html, body_text, dedupe_key, attempts, status").eq("id", id).maybeSingle();
  if (!m || m.status === "sent" || m.status === "skipped") return false;
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${cfg.apiKey}`, "Content-Type": "application/json", "Idempotency-Key": (m.dedupe_key ?? m.id).slice(0, 256) },
      body: JSON.stringify({ from: cfg.from, to: [m.to_email], subject: m.subject, html: m.body_html, text: m.body_text, ...(cfg.replyTo ? { reply_to: cfg.replyTo } : {}) }),
      signal: AbortSignal.timeout(10000),
    });
    const body = (await res.json().catch(() => ({}))) as { id?: string; message?: string; name?: string };
    if (res.ok) {
      await db.from("email_outbox").update({ status: "sent", provider_id: body.id ?? null, sent_at: new Date().toISOString(), attempts: m.attempts + 1, error: null }).eq("id", id);
      return true;
    }
    await db.from("email_outbox").update({ status: "failed", attempts: m.attempts + 1, error: `Resend ${res.status}: ${body.message ?? body.name ?? "error"}`.slice(0, 2000) }).eq("id", id);
  } catch (e) {
    await db.from("email_outbox").update({ status: "failed", attempts: m.attempts + 1, error: (e instanceof Error ? e.message : "network error").slice(0, 2000) }).eq("id", id);
  }
  return false;
}
