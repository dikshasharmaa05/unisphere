import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Signed links for email actions (confirm subscription, unsubscribe). Token = `<id>.<sig>`;
 * the scope is part of the signed payload, so a confirm token can't be used to unsubscribe
 * someone else and vice versa. Secret: EMAIL_LINK_SECRET (falls back to the service key).
 */
export type LinkScope = "confirm" | "unsub-sub" | "unsub-user" | "unsub-reminders";

const secret = () => {
  const s = process.env.EMAIL_LINK_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!s) throw new Error("EMAIL_LINK_SECRET (or SUPABASE_SERVICE_ROLE_KEY) is required for email links.");
  return s;
};
const sig = (scope: LinkScope, id: string) => createHmac("sha256", secret()).update(`${scope}:${id}`).digest("base64url").slice(0, 32);

export const signLink = (scope: LinkScope, id: string) => `${id}.${sig(scope, id)}`;

export function verifyLink(scope: LinkScope, token: string | null | undefined): string | null {
  if (!token) return null;
  const i = token.lastIndexOf(".");
  if (i < 1) return null;
  const id = token.slice(0, i);
  const given = Buffer.from(token.slice(i + 1));
  const want = Buffer.from(sig(scope, id));
  if (given.length !== want.length || !timingSafeEqual(given, want)) return null;
  return /^[0-9a-f-]{36}$/.test(id) ? id : null;
}
