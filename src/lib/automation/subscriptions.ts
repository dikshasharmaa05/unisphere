import "server-only";
import { siteUrl } from "@/lib/env";
import { sendEmail } from "@/lib/email/send";
import * as T from "@/lib/email/templates";
import { signLink, verifyLink } from "@/lib/email/tokens";
import { createAdminClient } from "@/lib/supabase/server";

/** Subscriber writes happen here, with the service role, after input validation. */
const db = () => createAdminClient();

export async function subscribeVisitor(email: string, frequency: "immediate" | "weekly" | "monthly", source: string) {
  const e = email.trim().toLowerCase();
  const { data: existing } = await db().from("newsletter_subscribers").select("id, status").eq("email", e).maybeSingle();
  let id = existing?.id;
  if (existing?.status === "active") return { already: true };
  if (existing) await db().from("newsletter_subscribers").update({ status: "pending", frequency, unsubscribed_at: null }).eq("id", existing.id);
  else {
    const { data } = await db().from("newsletter_subscribers").insert({ email: e, frequency, source, status: "pending" }).select("id").single();
    id = data?.id;
  }
  if (!id) return { already: false };
  const site = siteUrl();
  // One confirmation per subscriber per day at most (dedupe key includes the date).
  await sendEmail({
    to: e,
    template: "newsletter.confirm",
    dedupeKey: `nl-confirm:${id}:${new Date().toISOString().slice(0, 10)}`,
    email: T.newsletterConfirm({ confirmUrl: `${site}/newsletter/confirm?t=${encodeURIComponent(signLink("confirm", id))}`, siteUrl: site }),
  });
  return { already: false };
}

export async function confirmSubscription(token: string | null) {
  const id = verifyLink("confirm", token);
  if (!id) return false;
  const { data } = await db().from("newsletter_subscribers").update({ status: "active", confirmed_at: new Date().toISOString(), unsubscribed_at: null }).eq("id", id).neq("status", "active").select("id");
  if (data?.length) return true;
  const { data: row } = await db().from("newsletter_subscribers").select("status").eq("id", id).maybeSingle();
  return row?.status === "active";
}

/** Members: verified email already, so no double opt-in. null = turn off. */
export async function setMemberNewsletter(userId: string, email: string, frequency: "immediate" | "weekly" | "monthly" | null) {
  const e = email.toLowerCase();
  const { data: mine } = await db().from("newsletter_subscribers").select("id").eq("user_id", userId).maybeSingle();
  const { data: byEmail } = mine ? { data: null } : await db().from("newsletter_subscribers").select("id").eq("email", e).maybeSingle();
  const id = mine?.id ?? byEmail?.id;
  if (!frequency) {
    if (id) await db().from("newsletter_subscribers").update({ status: "unsubscribed", unsubscribed_at: new Date().toISOString() }).eq("id", id);
    return;
  }
  const row = { email: e, user_id: userId, frequency, status: "active", confirmed_at: new Date().toISOString(), unsubscribed_at: null, source: "account" };
  if (id) await db().from("newsletter_subscribers").update(row).eq("id", id);
  else await db().from("newsletter_subscribers").insert(row);
}

export type UnsubKind = "sub" | "user" | "rem";
const SCOPE = { sub: "unsub-sub", user: "unsub-user", rem: "unsub-reminders" } as const;

/** Apply an unsubscribe link. Returns what was turned off, or null for a bad link. */
export async function unsubscribe(kind: string | null, token: string | null): Promise<string | null> {
  if (kind !== "sub" && kind !== "user" && kind !== "rem") return null;
  const id = verifyLink(SCOPE[kind], token);
  if (!id) return null;
  if (kind === "sub") {
    await db().from("newsletter_subscribers").update({ status: "unsubscribed", unsubscribed_at: new Date().toISOString() }).eq("id", id);
    return "the newsletter";
  }
  await db().from("profiles").update(kind === "user" ? { notify_announcements: false } : { notify_reminders: false }).eq("id", id);
  return kind === "user" ? "announcements" : "reminder emails";
}
