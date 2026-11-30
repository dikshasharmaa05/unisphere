-- ─────────────────────────────────────────────────────────────────────────────
-- Phase 9 · change requests (corrections & withdrawals) + version history
--  * Insert guard: paper not withdrawn, one open request per paper, a correction
--    must describe the change, max 5 requests per person per day
--  * Requesters can cancel their own pending request
--  * discard_correction(): editors abandon a started correction (draft deleted)
--  * publish_correction v2: clears the now-outdated final PDF (returns its path so
--    the app can delete the file); readers get the regenerated PDF until a new upload
--  * change_request_queue() / change_request_counts() for the editorial desk
-- ─────────────────────────────────────────────────────────────────────────────

-- 1. Guard (definer: must see other people's open requests for the same paper).
create or replace function public.guard_change_request_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.reason := btrim(new.reason);
  new.proposed_changes := nullif(btrim(coalesce(new.proposed_changes, '')), '');
  if exists (select 1 from public.articles a where a.id = new.article_id and a.withdrawn_at is not null) then
    raise exception 'This paper has been withdrawn.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.change_requests c where c.article_id = new.article_id and c.status in ('pending', 'approved')) then
    raise exception 'There is already an open request for this paper — the editors are working on it.' using errcode = 'P0001';
  end if;
  if new.type = 'correction' and char_length(coalesce(new.proposed_changes, '')) < 10 then
    raise exception 'Describe the correction you’d like made (what to change, and where).' using errcode = 'P0001';
  end if;
  if (select count(*) from public.change_requests c where c.requester_id = new.requester_id and c.created_at > now() - interval '1 day') >= 5 then
    raise exception 'You’ve sent several requests today — please wait for the editors to reply.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke execute on function public.guard_change_request_insert() from public, anon, authenticated;
create trigger change_requests_guard before insert on public.change_requests
  for each row execute function public.guard_change_request_insert();

-- 2. Cancel own pending request.
create policy "change_requests: requester cancels pending" on public.change_requests for delete to authenticated
  using (requester_id = (select auth.uid()) and status = 'pending');
grant delete on public.change_requests to authenticated;

-- 3. Abandon a started correction.
create or replace function public.discard_correction(p_request uuid, p_note text default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  cr public.change_requests;
begin
  if not public.is_editor() then raise exception 'Editors only.' using errcode = '42501'; end if;
  select * into cr from public.change_requests where id = p_request for update;
  if cr.id is null or cr.type <> 'correction' or cr.status <> 'approved' then
    raise exception 'Only corrections in progress can be discarded.' using errcode = 'P0001';
  end if;
  if cr.resulting_version_id is not null then
    delete from public.submission_versions where id = cr.resulting_version_id and published_at is null and submitted_at is null;
  end if;
  update public.change_requests
     set status = 'rejected', resulting_version_id = null,
         decision_note = coalesce(nullif(btrim(p_note), ''), decision_note, 'The correction was not made.'),
         decided_by = (select auth.uid()), decided_at = now()
   where id = cr.id;
  perform public.log_event('correction.discarded', 'change_request', cr.id);
end;
$$;

-- 4. Publish a correction (v2: clears the outdated final PDF).
drop function if exists public.publish_correction(uuid);
create or replace function public.publish_correction(p_request uuid)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  cr      public.change_requests;
  old_pdf text;
begin
  if not public.is_editor() then raise exception 'Editors only.' using errcode = '42501'; end if;
  select * into cr from public.change_requests where id = p_request for update;
  if cr.id is null or cr.status <> 'approved' or cr.resulting_version_id is null then
    raise exception 'Start the correction first.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.submission_versions v where v.id = cr.resulting_version_id
             and (char_length(btrim(coalesce(v.title, ''))) = 0 or char_length(btrim(coalesce(v.abstract, ''))) < 50)) then
    raise exception 'The corrected version needs a title and an abstract (at least 50 characters).' using errcode = 'P0001';
  end if;
  select final_pdf_path into old_pdf from public.articles where id = cr.article_id;
  update public.submission_versions set submitted_at = now(), published_at = now()
   where id = cr.resulting_version_id and submitted_at is null;
  update public.articles set version_id = cr.resulting_version_id, final_pdf_path = null where id = cr.article_id;
  update public.submissions s set current_version_id = cr.resulting_version_id
   from public.articles a where a.id = cr.article_id and s.id = a.submission_id;
  update public.change_requests set status = 'completed' where id = cr.id;
  perform public.refresh_article(cr.article_id);
  perform public.log_event('correction.published', 'article', cr.article_id, jsonb_build_object('version', cr.resulting_version_id));
  return old_pdf;
end;
$$;

revoke execute on function public.discard_correction(uuid, text), public.publish_correction(uuid) from public, anon;
grant execute on function public.discard_correction(uuid, text), public.publish_correction(uuid) to authenticated;

-- 5. Editors' queue.
create or replace function public.change_request_queue(p_filter text default 'pending', p_limit integer default 50, p_offset integer default 0)
returns table (id uuid, type public.change_request_type, status public.request_status, reason text, proposed_changes text,
               created_at timestamptz, decided_at timestamptz, decision_note text, decider_name text,
               requester_name text, requester_email text,
               article_id uuid, article_slug text, article_title text, paper_no integer, current_version smallint, withdrawn boolean,
               draft_version_id uuid, draft_version smallint, draft_published boolean, total_count bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_editor() then raise exception 'Editors only.' using errcode = '42501'; end if;
  return query
  select c.id, c.type, c.status, c.reason, c.proposed_changes, c.created_at, c.decided_at, c.decision_note, dp.full_name,
         coalesce(nullif(rp.full_name, ''), 'Author'), rp.email,
         a.id, a.slug, v.title, a.paper_no, v.version, a.withdrawn_at is not null,
         dv.id, dv.version, dv.published_at is not null,
         count(*) over ()
  from public.change_requests c
  join public.articles a on a.id = c.article_id
  join public.submission_versions v on v.id = a.version_id
  left join public.profiles rp on rp.id = c.requester_id
  left join public.profiles dp on dp.id = c.decided_by
  left join public.submission_versions dv on dv.id = c.resulting_version_id
  where case p_filter
          when 'pending' then c.status = 'pending'
          when 'in_progress' then c.status = 'approved'
          when 'completed' then c.status = 'completed'
          when 'rejected' then c.status = 'rejected'
          else false end
  order by case when p_filter in ('pending', 'in_progress') then c.created_at end asc,
           coalesce(c.decided_at, c.created_at) desc
  limit least(greatest(coalesce(p_limit, 50), 1), 200)
  offset greatest(coalesce(p_offset, 0), 0);
end;
$$;

create or replace function public.change_request_counts()
returns table (pending bigint, in_progress bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_editor() then raise exception 'Editors only.' using errcode = '42501'; end if;
  return query select
    (select count(*) from public.change_requests where status = 'pending'),
    (select count(*) from public.change_requests where status = 'approved');
end;
$$;
revoke execute on function public.change_request_queue(text, integer, integer), public.change_request_counts() from public, anon;
grant execute on function public.change_request_queue(text, integer, integer), public.change_request_counts() to authenticated;
