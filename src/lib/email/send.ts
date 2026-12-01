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
  preference?: "notify_comments" | "notify_editorial" | "notify_reminders" | "notify_announcements";
  /** Bulk (newsletter, campaigns, digests): queued and sent in batches; carries List-Unsubscribe headers. */
  bulk?: { unsubscribeUrl: string; oneClickUrl: string };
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
      const { data: p } = await db.from("profiles").select("notify_comments, notify_editorial, notify_reminders, notify_announcements").eq("id", m.toUser).maybeSingle();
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
        {
          to_email: m.to,
          to_user: m.toUser ?? null,
          template: m.template,
          subject: m.email.subject,
          body_html: m.email.html,
          body_text: m.email.text,
          dedupe_key: m.dedupeKey,
          status,
          error,
          kind: m.bulk ? "bulk" : "transactional",
          // RFC 2369 / 8058: mail clients show an "Unsubscribe" button and can unsubscribe in one click.
          headers: m.bulk ? { "List-Unsubscribe": `<${m.bulk.oneClickUrl}>, <${m.bulk.unsubscribeUrl}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } : null,
        },
        { onConflict: "dedupe_key", ignoreDuplicates: true },
      )
      .select("id")
      .maybeSingle();
    if (insErr) throw insErr;
    if (!row || status !== "queued") return; // duplicate, logged-only, or skipped
    if (m.bulk) return; // bulk mail goes out in batches (deliverQueued)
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
  const { data: m } = await db.from("email_outbox").select("id, to_email, subject, body_html, body_text, dedupe_key, attempts, status, headers").eq("id", id).maybeSingle();
  if (!m || m.status === "sent" || m.status === "skipped") return false;
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${cfg.apiKey}`, "Content-Type": "application/json", "Idempotency-Key": (m.dedupe_key ?? m.id).slice(0, 256) },
      body: JSON.stringify({ from: cfg.from, to: [m.to_email], subject: m.subject, html: m.body_html, text: m.body_text, ...(m.headers ? { headers: m.headers } : {}), ...(cfg.replyTo ? { reply_to: cfg.replyTo } : {}) }),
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

/**
 * Send queued mail in batches of 100 through Resend's batch endpoint (bulk mail, and any
 * transactional mail whose first attempt didn't run). Returns how many were sent.
 */
export async function deliverQueued(limit = 1000): Promise<{ sent: number; failed: number }> {
  const cfg = emailConfig();
  if (!cfg) return { sent: 0, failed: 0 };
  const db = createAdminClient();
  const { data: rows } = await db
    .from("email_outbox")
    .select("id, to_email, subject, body_html, body_text, headers, attempts")
    .eq("status", "queued")
    .order("created_at")
    .limit(Math.min(limit, 5000));
  let sent = 0;
  let failed = 0;
  for (let i = 0; i < (rows ?? []).length; i += 100) {
    const chunk = rows!.slice(i, i + 100);
    try {
      const res = await fetch("https://api.resend.com/emails/batch", {
        method: "POST",
        headers: { Authorization: `Bearer ${cfg.apiKey}`, "Content-Type": "application/json", "Idempotency-Key": `batch-${chunk[0]!.id}-${chunk.length}` },
        body: JSON.stringify(
          chunk.map((m) => ({ from: cfg.from, to: [m.to_email], subject: m.subject, html: m.body_html, text: m.body_text, ...(m.headers ? { headers: m.headers } : {}), ...(cfg.replyTo ? { reply_to: cfg.replyTo } : {}) })),
        ),
        signal: AbortSignal.timeout(20000),
      });
      const body = (await res.json().catch(() => ({}))) as { data?: { id: string }[]; message?: string };
      if (res.ok) {
        const now = new Date().toISOString();
        await Promise.all(chunk.map((m, k) => db.from("email_outbox").update({ status: "sent", provider_id: body.data?.[k]?.id ?? null, sent_at: now, attempts: m.attempts + 1, error: null }).eq("id", m.id)));
        sent += chunk.length;
      } else {
        await Promise.all(chunk.map((m) => db.from("email_outbox").update({ status: "failed", attempts: m.attempts + 1, error: `Resend ${res.status}: ${body.message ?? "error"}`.slice(0, 2000) }).eq("id", m.id)));
        failed += chunk.length;
      }
    } catch (e) {
      await Promise.all(chunk.map((m) => db.from("email_outbox").update({ status: "failed", attempts: m.attempts + 1, error: (e instanceof Error ? e.message : "network error").slice(0, 2000) }).eq("id", m.id)));
      failed += chunk.length;
    }
  }
  return { sent, failed };
}

/**
 * Queue many emails at once (campaigns, digests): one insert per 500 rows, duplicates
 * ignored by dedupe key. Recipients are pre-filtered by the caller (preferences).
 */
export async function queueBulk(items: (Outgoing & { bulk: NonNullable<Outgoing["bulk"]> })[]): Promise<number> {
  if (!items.length) return 0;
  const db = createAdminClient();
  const configured = !!emailConfig();
  let queued = 0;
  for (let i = 0; i < items.length; i += 500) {
    const rows = items.slice(i, i + 500).map((m) => {
      const testAddr = undeliverable(m.to);
      return {
        to_email: m.to,
        to_user: m.toUser ?? null,
        template: m.template,
        subject: m.email.subject,
        body_html: m.email.html,
        body_text: m.email.text,
        dedupe_key: m.dedupeKey,
        status: !configured ? "logged" : testAddr ? "skipped" : "queued",
        error: configured && testAddr ? "Test or reserved address — not delivered." : null,
        kind: "bulk",
        headers: { "List-Unsubscribe": `<${m.bulk.oneClickUrl}>, <${m.bulk.unsubscribeUrl}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
      };
    });
    const { data, error } = await db.from("email_outbox").upsert(rows, { onConflict: "dedupe_key", ignoreDuplicates: true }).select("id");
    if (error) console.error("[email] bulk insert failed", error.message);
    queued += data?.length ?? 0;
  }
  return queued;
}
