-- JD Telecom AI receptionist: one row per Retell call.
-- Deliberately not "if not exists": if an older, different "calls" table is
-- present this must fail loudly instead of leaving the wrong columns in place.

begin;

create table public.calls (
  id                uuid primary key default gen_random_uuid(),
  retell_call_id    text not null unique check (retell_call_id <> ''),
  retell_agent_id   text,
  caller_number     text,
  called_number     text,
  call_started_at   timestamptz,
  call_ended_at     timestamptz,
  duration          integer check (duration >= 0),
  call_status       text,
  call_summary      text,
  call_successful   boolean,
  user_sentiment    text,
  caller_details    text,
  request_type      text,
  request_summary   text,
  customer_name     text,
  property_name     text,
  property_address  text,
  callback_number   text,
  customer_email    text,
  issue_description text,
  urgency           text,
  full_transcript   text,
  recording_url     text,
  email_status      text not null default 'not_ready'
                    check (email_status in ('not_ready', 'pending', 'sending', 'sent', 'failed')),
  email_sent_at     timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  check (email_status <> 'sent' or email_sent_at is not null)
);

comment on column public.calls.duration is 'Call length in whole seconds';
comment on column public.calls.email_status is
  'not_ready = waiting for call_analyzed; pending = queued or will retry; sending = in progress; sent; failed = needs attention';

create index calls_started_at_idx on public.calls (call_started_at desc);
create index calls_unsent_email_idx on public.calls (email_status, created_at)
  where email_status in ('pending', 'sending', 'failed');

create or replace function public.calls_set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger calls_set_updated_at
  before update on public.calls
  for each row execute function public.calls_set_updated_at();

-- Customer data: only the server-side secret key (service_role) may touch it.
alter table public.calls enable row level security;
revoke all on public.calls from anon, authenticated;
grant select, insert, update on public.calls to service_role;

commit;
