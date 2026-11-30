-- ─────────────────────────────────────────────────────────────────────────────
-- Phase 10 · transactional email
--  * email_outbox: every notification the app sends (or would send) — recipient,
--    template, rendered subject/body, delivery status. Written only by the server
--    (service role); editors can read it (Email log in the desk).
--  * profiles.notify_comments / notify_editorial: opt-outs for non-essential mail.
--    Submission, review and decision emails are always sent.
-- ─────────────────────────────────────────────────────────────────────────────

create table public.email_outbox (
  id           uuid primary key default gen_random_uuid(),
  created_at   timestamptz not null default now(),
  to_email     text not null check (char_length(to_email) between 3 and 320),
  to_user      uuid references public.profiles (id) on delete set null,
  template     text not null check (char_length(template) <= 80),
  subject      text not null check (char_length(subject) <= 300),
  body_html    text not null,
  body_text    text not null,
  dedupe_key   text unique check (char_length(dedupe_key) <= 300),
  status       text not null default 'queued' check (status in ('queued', 'sent', 'failed', 'logged', 'skipped')),
  provider_id  text,
  error        text check (char_length(error) <= 2000),
  attempts     smallint not null default 0,
  sent_at      timestamptz
);
create index email_outbox_created_idx on public.email_outbox (created_at desc);
create index email_outbox_status_idx on public.email_outbox (status) where status in ('queued', 'failed');
comment on table public.email_outbox is
  'Notification log. Inserted/updated by the server with the service role only. status: logged = recorded but email sending is not configured; skipped = recipient opted out.';

alter table public.email_outbox enable row level security;
create policy "email_outbox: editors read" on public.email_outbox for select to authenticated using ((select public.is_editor()));
revoke all on public.email_outbox from anon, authenticated;
grant select on public.email_outbox to authenticated;

alter table public.profiles
  add column notify_comments  boolean not null default true,
  add column notify_editorial boolean not null default true;
grant update (notify_comments, notify_editorial) on public.profiles to authenticated;
