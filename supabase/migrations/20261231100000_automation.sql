-- ─────────────────────────────────────────────────────────────────────────────
-- Phase 12 · email automation (reminders, newsletter, campaigns, welcome)
--  * newsletter_subscribers: visitors (double opt-in) and members; frequency
--  * campaigns: editor-written announcements / calls for papers (draft → scheduled → sent)
--  * email_outbox: + kind (transactional | bulk) and headers (List-Unsubscribe) for batch delivery
--  * profiles: + notify_reminders, notify_announcements (opt-outs)
--  * site_settings 'automation': switches and timings (editable in the desk)
-- All writes go through the server (service role) or editor-only RLS; subscribers never
-- see other subscribers.
-- ─────────────────────────────────────────────────────────────────────────────

create table public.newsletter_subscribers (
  id               uuid primary key default gen_random_uuid(),
  email            text not null unique check (email = lower(email) and email ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' and char_length(email) <= 320),
  user_id          uuid unique references public.profiles (id) on delete cascade,
  status           text not null default 'pending' check (status in ('pending', 'active', 'unsubscribed')),
  frequency        text not null default 'weekly' check (frequency in ('immediate', 'weekly', 'monthly')),
  source           text check (char_length(source) <= 40),
  created_at       timestamptz not null default now(),
  confirmed_at     timestamptz,
  unsubscribed_at  timestamptz,
  last_digest_at   timestamptz
);
create index newsletter_subscribers_status_idx on public.newsletter_subscribers (status, frequency);
alter table public.newsletter_subscribers enable row level security;
create policy "subscribers: own or editors read" on public.newsletter_subscribers for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_editor()));
revoke all on public.newsletter_subscribers from anon, authenticated;
grant select on public.newsletter_subscribers to authenticated;      -- writes: server (service role) only

create table public.campaigns (
  id               uuid primary key default gen_random_uuid(),
  name             text not null check (char_length(name) between 1 and 120),
  subject          text not null default '' check (char_length(subject) <= 180),
  preheader        text check (char_length(preheader) <= 200),
  body             text not null default '' check (char_length(body) <= 20000),
  cta_label        text check (char_length(cta_label) <= 60),
  cta_url          text check (char_length(cta_url) <= 500 and (cta_url is null or cta_url ~ '^(https://|/)')),
  audience         text not null default 'subscribers' check (audience in ('subscribers', 'authors', 'reviewers', 'members')),
  status           text not null default 'draft' check (status in ('draft', 'scheduled', 'sending', 'sent', 'cancelled')),
  scheduled_at     timestamptz,
  sent_at          timestamptz,
  recipients       integer not null default 0,
  created_by       uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index campaigns_status_idx on public.campaigns (status, scheduled_at);
create trigger campaigns_set_updated_at before update on public.campaigns for each row execute function public.set_updated_at();
alter table public.campaigns enable row level security;
create policy "campaigns: editors" on public.campaigns for all to authenticated
  using ((select public.is_editor())) with check ((select public.is_editor()));
revoke all on public.campaigns from anon, authenticated;
grant select, insert, update, delete on public.campaigns to authenticated;

alter table public.email_outbox
  add column kind    text not null default 'transactional' check (kind in ('transactional', 'bulk')),
  add column headers jsonb;
create index email_outbox_queued_idx on public.email_outbox (created_at) where status = 'queued';

alter table public.profiles
  add column notify_reminders     boolean not null default true,
  add column notify_announcements boolean not null default true;
grant update (notify_reminders, notify_announcements) on public.profiles to authenticated;

insert into public.site_settings (key, value) values ('automation', jsonb_build_object(
  'reviewer_reminders', true, 'reviewer_days_before', 3, 'reviewer_overdue_every', 7,
  'revision_reminders', true, 'revision_days', jsonb_build_array(7, 21),
  'draft_reminders', true, 'draft_days', jsonb_build_array(7, 21),
  'editor_digest', true, 'editor_digest_weekday', 1,
  'newsletter', true, 'weekly_digest_weekday', 1, 'monthly_digest_day', 1,
  'welcome', true
)) on conflict (key) do nothing;
insert into public.site_settings (key, value) values ('automation_last_run', 'null'::jsonb) on conflict (key) do nothing;
