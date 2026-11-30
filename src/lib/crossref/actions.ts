"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getViewer, hasAnyRole, ROLE_GROUPS } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { suggestDoi } from "./deposit";

type Res = { ok: true; message: string } | { ok: false; error: string };
const ids = z.array(z.uuid()).min(1, "Select at least one paper.").max(1000);
const editor = async () => hasAnyRole(await getViewer(), ROLE_GROUPS.admin);

/** Give DOIs (from the configured pattern) to selected papers that don't have one. */
export async function assignDoisAction(input: unknown): Promise<Res> {
  if (!(await editor())) return { ok: false, error: "You don’t have permission to do that." };
  const p = ids.safeParse(input);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Invalid selection." };
  const supabase = await createClient();
  const { data: rows } = await supabase.from("articles").select("id, paper_no, published_at, doi").in("id", p.data).is("doi", null);
  let n = 0;
  for (const r of rows ?? []) {
    const doi = suggestDoi(r.paper_no, r.published_at);
    if (!doi) return { ok: false, error: "Set the journal’s DOI prefix first (src/config/journal.ts → doiPrefix)." };
    const { error } = await supabase.from("articles").update({ doi }).eq("id", r.id).is("doi", null);
    if (!error) n++;
  }
  revalidatePath("/admin/crossref");
  return n ? { ok: true, message: `Assigned ${n} DOI${n === 1 ? "" : "s"}. Download the deposit file and upload it to Crossref to make them resolve.` } : { ok: false, error: "The selected papers already have DOIs." };
}

/** After Crossref confirms the deposit: record it. */
export async function markDepositedAction(input: unknown): Promise<Res> {
  if (!(await editor())) return { ok: false, error: "You don’t have permission to do that." };
  const p = z.object({ ids, deposited: z.boolean() }).safeParse(input);
  if (!p.success) return { ok: false, error: "Invalid selection." };
  const supabase = await createClient();
  const { error, count } = await supabase
    .from("articles")
    .update({ doi_deposited_at: p.data.deposited ? new Date().toISOString() : null }, { count: "exact" })
    .in("id", p.data.ids)
    .not("doi", "is", null);
  if (error) return { ok: false, error: "Couldn’t update." };
  revalidatePath("/admin/crossref");
  return { ok: true, message: p.data.deposited ? `Marked ${count ?? 0} as registered with Crossref.` : `Marked ${count ?? 0} as not registered.` };
}
