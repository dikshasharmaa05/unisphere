-- ─────────────────────────────────────────────────────────────────────────────
-- SEO / E-E-A-T · public author pages + editorial board
--  * profiles.handle (stable URL slug), bio, public_profile (opt-out)
--  * profiles.board_title / board_rank — set by admins only (editorial board page)
--  * public_author(handle), public_author_articles(handle), public_author_handles(),
--    editorial_board(): public, read-only, never expose email / user id
--  * published_authors v2: + author_handle (linked accounts with a public page)
-- A public author page exists only for people with a published paper or a board seat.
-- ─────────────────────────────────────────────────────────────────────────────

create or replace function public.slugify_name(p text)
returns text language sql immutable set search_path = '' as $$
  select coalesce(nullif(trim(both '-' from regexp_replace(translate(lower(coalesce(p, '')),
    'àáâãäåāăąçćčďèéêëēėęěğìíîïīįıľłñńňòóôõöøōőŕřśšşßťùúûüūůűųýÿžźż',
    'aaaaaaaaacccdeeeeeeeegiiiiiiillnnnoooooooorrsssstuuuuuuuuyyzzz'), '[^a-z0-9]+', '-', 'g')), ''), 'author');
$$;

alter table public.profiles
  add column handle text unique check (handle ~ '^[a-z0-9-]{3,80}$'),
  add column bio text check (char_length(bio) <= 1500),
  add column public_profile boolean not null default true,
  add column board_title text check (char_length(board_title) <= 80),
  add column board_rank smallint not null default 100;

-- Stable handle: name slug + first 6 chars of the id (never changes after creation).
create or replace function public.set_profile_handle()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.handle is null then
    new.handle := left(public.slugify_name(new.full_name), 60) || '-' || left(replace(new.id::text, '-', ''), 6);
  end if;
  return new;
end;
$$;
revoke execute on function public.set_profile_handle() from public, anon, authenticated;
create trigger profiles_handle before insert or update on public.profiles for each row execute function public.set_profile_handle();
update public.profiles set handle = left(public.slugify_name(full_name), 60) || '-' || left(replace(id::text, '-', ''), 6) where handle is null;

grant update (bio, public_profile) on public.profiles to authenticated;   -- own row (RLS); board fields via set_board_member()

-- Who qualifies for a public page.
create or replace function public.has_public_page(p_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles p where p.id = p_user and p.public_profile)
     and (
       exists (select 1 from public.profiles p where p.id = p_user and p.board_title is not null)
       or exists (select 1 from public.articles a join public.submissions s on s.id = a.submission_id where s.submitter_id = p_user)
       or exists (select 1 from public.articles a join public.submission_authors sa on sa.version_id = a.version_id where sa.user_id = p_user)
     );
$$;
revoke execute on function public.has_public_page(uuid) from public, anon, authenticated;

create or replace function public.public_author(p_handle text)
returns table (handle text, full_name text, affiliation text, affiliation_ror text, orcid text, bio text, board_title text)
language sql stable security definer set search_path = '' as $$
  select p.handle, p.full_name, p.affiliation, p.affiliation_ror, p.orcid, p.bio, p.board_title
  from public.profiles p
  where p.handle = p_handle and public.has_public_page(p.id);
$$;

create or replace function public.public_author_articles(p_handle text)
returns table (slug text, title text, paper_no integer, published_at timestamptz, discipline text, withdrawn boolean)
language sql stable security definer set search_path = '' as $$
  select distinct on (a.id) a.slug, v.title, a.paper_no, a.published_at, d.name, a.withdrawn_at is not null
  from public.profiles p
  join public.articles a on true
  join public.submission_versions v on v.id = a.version_id
  join public.submissions s on s.id = a.submission_id
  left join public.disciplines d on d.id = a.discipline_id
  where p.handle = p_handle and public.has_public_page(p.id)
    and (s.submitter_id = p.id or exists (select 1 from public.submission_authors sa where sa.version_id = a.version_id and sa.user_id = p.id))
  order by a.id, a.published_at desc;
$$;

create or replace function public.public_author_handles()
returns table (handle text, updated_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select p.handle, p.updated_at from public.profiles p where public.has_public_page(p.id);
$$;

create or replace function public.editorial_board()
returns table (handle text, full_name text, affiliation text, orcid text, bio text, board_title text)
language sql stable security definer set search_path = '' as $$
  select p.handle, p.full_name, p.affiliation, p.orcid, p.bio, p.board_title
  from public.profiles p
  where p.board_title is not null and p.public_profile
  order by p.board_rank, p.full_name;
$$;

-- Admins seat / unseat board members.
create or replace function public.set_board_member(p_user uuid, p_title text, p_rank smallint default 100)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Admins only.' using errcode = '42501'; end if;
  update public.profiles set board_title = nullif(btrim(p_title), ''), board_rank = coalesce(p_rank, 100) where id = p_user;
  if not found then raise exception 'User not found.' using errcode = 'P0001'; end if;
  perform public.log_event('board.updated', 'profile', p_user, jsonb_build_object('title', nullif(btrim(p_title), '')));
end;
$$;
revoke execute on function public.set_board_member(uuid, text, smallint) from public, anon;
grant execute on function public.set_board_member(uuid, text, smallint) to authenticated;
grant execute on function public.public_author(text), public.public_author_articles(text), public.public_author_handles(), public.editorial_board() to anon, authenticated;

-- published_authors v2: link to the author's public page when there is one.
drop function if exists public.published_authors(uuid);
create or replace function public.published_authors(p_version uuid)
returns table ("position" smallint, full_name text, affiliation text, affiliation_ror text, orcid text, is_corresponding boolean, author_handle text)
language sql stable security definer set search_path = '' as $$
  select a.position, a.full_name, a.affiliation, a.affiliation_ror, a.orcid, a.is_corresponding,
         (select p.handle from public.profiles p where p.id = a.user_id and public.has_public_page(p.id))
  from public.submission_authors a
  join public.submission_versions v on v.id = a.version_id
  where a.version_id = p_version and v.published_at is not null
  order by a.position;
$$;
comment on function public.published_authors(uuid) is
  'Author names/affiliations/ORCID (+ public page handle) of a published version. Never email or user_id.';
grant execute on function public.published_authors(uuid) to anon, authenticated;
