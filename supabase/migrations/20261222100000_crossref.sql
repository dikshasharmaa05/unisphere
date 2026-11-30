-- ─────────────────────────────────────────────────────────────────────────────
-- Phase 11 · SEO & Crossref
--  * articles.doi_deposited_at: when the DOI metadata was registered with Crossref
--  * crossref_batches: history of deposit files the editors generated (who, when, which papers)
-- ─────────────────────────────────────────────────────────────────────────────
alter table public.articles add column doi_deposited_at timestamptz;
grant update (doi_deposited_at) on public.articles to authenticated;   -- RLS: editors only ("articles: editors update")

create table public.crossref_batches (
  id          uuid primary key default gen_random_uuid(),
  batch_id    text not null unique check (char_length(batch_id) <= 100),
  created_at  timestamptz not null default now(),
  created_by  uuid default auth.uid() references public.profiles (id) on delete set null,
  article_ids uuid[] not null check (cardinality(article_ids) between 1 and 1000),
  deposited_at timestamptz
);
create index crossref_batches_created_idx on public.crossref_batches (created_at desc);
alter table public.crossref_batches enable row level security;
create policy "crossref_batches: editors" on public.crossref_batches for all to authenticated
  using ((select public.is_editor())) with check ((select public.is_editor()));
revoke all on public.crossref_batches from anon, authenticated;
grant select, insert, update (deposited_at) on public.crossref_batches to authenticated;
