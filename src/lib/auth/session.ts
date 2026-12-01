import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import type { User } from "@supabase/supabase-js";
import { isSupabaseConfigured } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";
import type { AppRole, ProfileRow } from "@/lib/supabase/types";
import { signInPath } from "./redirect";

export type Viewer = {
  user: SessionUser;
  profile: Pick<ProfileRow, "full_name" | "affiliation" | "affiliation_ror" | "orcid" | "email" | "notify_comments" | "notify_editorial" | "handle" | "bio" | "public_profile" | "notify_reminders" | "notify_announcements"> | null;
  roles: AppRole[];
};

/** The signed-in user (fields the app needs). */
export type SessionUser = Pick<User, "id" | "email" | "app_metadata" | "user_metadata">;

/**
 * The authenticated user. `getClaims()` verifies the session JWT's signature locally
 * against the project's published ES256 keys (no network round-trip per request; falls
 * back to asking Supabase Auth if the project used symmetric keys). Never trusts an
 * unverified cookie. Cached per request.
 */
export const getUser = cache(async (): Promise<SessionUser | null> => {
  if (!isSupabaseConfigured()) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();
  const c = data?.claims;
  if (error || !c?.sub) return null;
  return {
    id: c.sub,
    email: typeof c.email === "string" ? c.email : undefined,
    app_metadata: (c.app_metadata ?? {}) as User["app_metadata"],
    user_metadata: (c.user_metadata ?? {}) as User["user_metadata"],
  };
});

/** User + profile + roles (RLS limits the reads to the user's own rows). Cached per request. */
export const getViewer = cache(async (): Promise<Viewer | null> => {
  const user = await getUser();
  if (!user) return null;
  const supabase = await createClient();
  const [{ data: profile }, { data: roleRows }] = await Promise.all([
    supabase.from("profiles").select("full_name, affiliation, affiliation_ror, orcid, email, notify_comments, notify_editorial, handle, bio, public_profile, notify_reminders, notify_announcements").eq("id", user.id).maybeSingle(),
    supabase.from("user_roles").select("role").eq("user_id", user.id),
  ]);
  const roles = (roleRows ?? []).map((r) => r.role);
  return { user, profile, roles: roles.length ? roles : ["reader"] };
});

export const hasAnyRole = (viewer: Viewer | null, roles: readonly AppRole[]) =>
  !!viewer && viewer.roles.some((r) => roles.includes(r));

/** Redirects to the sign-in page (then back to `next`) when signed out. */
export async function requireUser(next: string): Promise<Viewer> {
  const viewer = await getViewer();
  if (!viewer) redirect(signInPath(next));
  return viewer;
}

/**
 * Requires one of `roles`. Signed out → sign in; signed in without the role → friendly 403.
 * Pages must call this even though the proxy also checks the session: it is the real guard
 * (and RLS is the backstop for data).
 */
export async function requireRole(roles: readonly AppRole[], next: string): Promise<Viewer> {
  const viewer = await requireUser(next);
  if (!hasAnyRole(viewer, roles)) redirect(`/forbidden?from=${encodeURIComponent(next)}`);
  return viewer;
}

/** Role groups used by route guards. */
export const ROLE_GROUPS = {
  review: ["reviewer", "editor", "admin"],
  admin: ["editor", "admin"],
} as const satisfies Record<string, readonly AppRole[]>;
