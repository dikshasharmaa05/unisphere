"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getViewer, hasAnyRole, ROLE_GROUPS } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { deliver, isEmailConfigured } from "./send";

/** Editors: retry a failed email (or send one that was only logged, once sending is set up). */
export async function retryEmailAction(id: string): Promise<{ ok: true; message: string } | { ok: false; error: string }> {
  if (!hasAnyRole(await getViewer(), ROLE_GROUPS.admin)) return { ok: false, error: "You don’t have permission to do that." };
  if (!isEmailConfigured()) return { ok: false, error: "Email sending isn’t set up yet (RESEND_API_KEY / EMAIL_FROM)." };
  const emailId = z.uuid().parse(id);
  // Confirm the caller can see it (RLS: editors) before using the service role.
  const supabase = await createClient();
  const { data } = await supabase.from("email_outbox").select("id, status").eq("id", emailId).maybeSingle();
  if (!data || !["failed", "logged"].includes(data.status)) return { ok: false, error: "Only failed or unsent emails can be sent again." };
  const ok = await deliver(emailId);
  revalidatePath("/admin/emails");
  return ok ? { ok: true, message: "Sent." } : { ok: false, error: "Still failing — see the error on the email." };
}
