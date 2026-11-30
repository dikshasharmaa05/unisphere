-- ─────────────────────────────────────────────────────────────────────────────
-- Phase 8 · discussion & moderation
--  * Replies (one level deep, to approved comments on the same article)
--  * Posting limits (anti-spam): 5 comments per 10 minutes, 20 waiting at once
--  * Reports: readers flag approved comments for editors to re-check
--  * get_article_comments v2: role badge (author/editor/reader), affiliation,
--    the caller's own rejected comments with the editor's note
--  * moderation_queue(): editors' queue (pending / reported / approved / rejected)
--  * moderate_comment clears reports once an editor has decided
-- ─────────────────────────────────────────────────────────────────────────────

-- 1. Guard new comments (invoker: only sees what the poster can see).
create or replace function public.guard_comment_insert()
returns trigger language plpgsql set search_path = '' as $$
declare
  par record;
begin
  new.body := btrim(new.body);
  if new.parent_id is not null then
    select c.article_id, c.parent_id, c.status into par from public.comments c where c.id = new.parent_id;
    if par is null or par.status <> 'approved' then
      raise exception 'You can only reply to published comments.' using errcode = 'P0001';
    end if;
    if par.article_id <> new.article_id then
      raise exception 'Reply must be on the same article.' using errcode = 'P0001';
    end if;
    if par.parent_id is not null then
      raise exception 'Replies can’t be nested further — reply to the original comment.' using errcode = 'P0001';
    end if;
  end if;
  if (select count(*) from public.comments c where c.author_id = new.author_id and c.created_at > now() - interval '10 minutes') >= 5 then
    raise exception 'You’re posting very quickly — please wait a few minutes.' using errcode = 'P0001';
  end if;
  if (select count(*) from public.comments c where c.author_id = new.author_id and c.status = 'pending') >= 20 then
    raise exception 'You have many comments waiting for moderation — please wait for them to be reviewed.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke execute on function public.guard_comment_insert() from public, anon, authenticated;
create trigger comments_guard before insert on public.comments
  for each row execute function public.guard_comment_insert();

-- 2. Reports
create table public.comment_reports (
  comment_id  uuid not null references public.comments (id) on delete cascade,
  reporter_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  reason      text check (char_length(reason) <= 500),
  created_at  timestamptz not null default now(),
  primary key (comment_id, reporter_id)
);
create index comment_reports_comment_idx on public.comment_reports (comment_id);
alter table public.comment_reports enable row level security;
create policy "reports: own or editors read" on public.comment_reports for select to authenticated
  using (reporter_id = (select auth.uid()) or (select public.is_editor()));
create policy "reports: report approved comments of others" on public.comment_reports for insert to authenticated
  with check (reporter_id = (select auth.uid())
              and exists (select 1 from public.comments c where c.id = comment_id and c.status = 'approved' and c.author_id <> (select auth.uid())));
create policy "reports: editors delete" on public.comment_reports for delete to authenticated
  using ((select public.is_editor()));
revoke all on public.comment_reports from anon, authenticated;
grant select, delete on public.comment_reports to authenticated;
grant insert (comment_id, reason) on public.comment_reports to authenticated;

-- 3. Public discussion
drop function if exists public.get_article_comments(uuid);
create or replace function public.get_article_comments(p_article uuid)
returns table (id uuid, parent_id uuid, body text, status public.comment_status, created_at timestamptz,
               author_name text, author_affiliation text, author_role text, is_mine boolean,
               moderation_note text, reported_by_me boolean)
language sql stable security definer set search_path = '' as $$
  select c.id, c.parent_id, c.body, c.status, c.created_at,
         coalesce(nullif(p.full_name, ''), 'Reader'),
         nullif(p.affiliation, ''),
         case
           when exists (select 1 from public.articles ar join public.submissions s on s.id = ar.submission_id
                        where ar.id = c.article_id
                          and (s.submitter_id = c.author_id
                               or exists (select 1 from public.submission_authors a where a.version_id = ar.version_id and a.user_id = c.author_id)))
             then 'author'
           when exists (select 1 from public.user_roles r where r.user_id = c.author_id and r.role in ('editor', 'admin')) then 'editor'
           else 'reader'
         end,
         c.author_id = (select auth.uid()),
         case when c.author_id = (select auth.uid()) then c.moderation_note end,
         exists (select 1 from public.comment_reports cr where cr.comment_id = c.id and cr.reporter_id = (select auth.uid()))
  from public.comments c
  join public.profiles p on p.id = c.author_id
  where c.article_id = p_article
    and (c.status = 'approved' or c.author_id = (select auth.uid()))
  order by c.created_at;
$$;
grant execute on function public.get_article_comments(uuid) to anon, authenticated;

-- 4. Editors' queue
create or replace function public.moderation_queue(p_filter text default 'pending', p_limit integer default 50, p_offset integer default 0)
returns table (id uuid, body text, status public.comment_status, created_at timestamptz, parent_id uuid, parent_body text,
               moderated_at timestamptz, moderation_note text, moderator_name text,
               author_id uuid, author_name text, author_email text, author_affiliation text,
               article_id uuid, article_slug text, article_title text, paper_no integer,
               report_count bigint, report_reasons text[], total_count bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_editor() then raise exception 'Editors only.' using errcode = '42501'; end if;
  return query
  select c.id, c.body, c.status, c.created_at, c.parent_id, pc.body,
         c.moderated_at, c.moderation_note, mp.full_name,
         c.author_id, coalesce(nullif(p.full_name, ''), 'Reader'), p.email, p.affiliation,
         a.id, a.slug, v.title, a.paper_no,
         (select count(*) from public.comment_reports r where r.comment_id = c.id),
         coalesce((select array_agg(r.reason order by r.created_at) from public.comment_reports r where r.comment_id = c.id and r.reason is not null), '{}'),
         count(*) over ()
  from public.comments c
  join public.profiles p on p.id = c.author_id
  join public.articles a on a.id = c.article_id
  join public.submission_versions v on v.id = a.version_id
  left join public.comments pc on pc.id = c.parent_id
  left join public.profiles mp on mp.id = c.moderated_by
  where case p_filter
          when 'pending' then c.status = 'pending'
          when 'reported' then c.status = 'approved' and exists (select 1 from public.comment_reports r where r.comment_id = c.id)
          when 'approved' then c.status = 'approved'
          when 'rejected' then c.status = 'rejected'
          else false
        end
  order by case when p_filter in ('pending', 'reported') then c.created_at end asc,
           coalesce(c.moderated_at, c.created_at) desc
  limit least(greatest(coalesce(p_limit, 50), 1), 200)
  offset greatest(coalesce(p_offset, 0), 0);
end;
$$;
revoke execute on function public.moderation_queue(text, integer, integer) from public, anon;
grant execute on function public.moderation_queue(text, integer, integer) to authenticated;

-- Counts for the desk tiles / sidebar.
create or replace function public.moderation_counts()
returns table (pending bigint, reported bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_editor() then raise exception 'Editors only.' using errcode = '42501'; end if;
  return query select
    (select count(*) from public.comments where status = 'pending'),
    (select count(distinct r.comment_id) from public.comment_reports r join public.comments c on c.id = r.comment_id where c.status = 'approved');
end;
$$;
revoke execute on function public.moderation_counts() from public, anon;
grant execute on function public.moderation_counts() to authenticated;

-- 5. Moderation clears reports (the editor has looked at it).
create or replace function public.moderate_comment(p_comment uuid, p_approve boolean, p_note text default null)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_editor() then raise exception 'Editors only.' using errcode = '42501'; end if;
  update public.comments
     set status = case when p_approve then 'approved' else 'rejected' end::public.comment_status,
         moderated_by = (select auth.uid()), moderated_at = now(), moderation_note = nullif(btrim(p_note), '')
   where id = p_comment;
  if not found then raise exception 'Comment not found.' using errcode = 'P0001'; end if;
  delete from public.comment_reports where comment_id = p_comment;
  perform public.log_event(case when p_approve then 'comment.approved' else 'comment.rejected' end, 'comment', p_comment);
end;
$$;
