import "server-only";
import { cache } from "react";
import { createPublicClient } from "@/lib/supabase/server";

export type PublicAuthor = { handle: string; full_name: string; affiliation: string | null; affiliation_ror: string | null; orcid: string | null; bio: string | null; board_title: string | null };
export type AuthorArticle = { slug: string; title: string; paper_no: number; published_at: string; discipline: string | null; withdrawn: boolean };

export const getPublicAuthor = cache(async (handle: string): Promise<PublicAuthor | null> => {
  if (!/^[a-z0-9-]{3,80}$/.test(handle)) return null;
  const { data } = await createPublicClient().rpc("public_author", { p_handle: handle });
  return ((data ?? [])[0] as PublicAuthor | undefined) ?? null;
});

export async function getAuthorArticles(handle: string): Promise<AuthorArticle[]> {
  const { data } = await createPublicClient().rpc("public_author_articles", { p_handle: handle });
  return ((data ?? []) as AuthorArticle[]).sort((a, b) => b.published_at.localeCompare(a.published_at));
}

export async function getEditorialBoard() {
  const { data } = await createPublicClient().rpc("editorial_board");
  return (data ?? []) as Omit<PublicAuthor, "affiliation_ror">[];
}

export async function getAuthorHandles() {
  const { data } = await createPublicClient().rpc("public_author_handles");
  return (data ?? []) as { handle: string; updated_at: string }[];
}
