-- Route Exceptions: a personal audit trail for days when visit targets could not be met.
--
-- One row per user per calendar day. Includes reason, free-text notes, and
-- planned vs actual stop counts so the rep can prove context if ever questioned.
-- Safe to run twice: CREATE TABLE IF NOT EXISTS + DROP/CREATE policy guards.

create table if not exists public.route_exceptions (
  id           uuid        primary key default gen_random_uuid(),
  user_id      uuid        not null default auth.uid()
                           references public.profiles (id) on delete cascade,
  date         date        not null,
  reason       text        not null,
  notes        text        not null default '',
  stores_planned  integer not null default 0,
  stores_visited  integer not null default 0,
  plan_type    text        not null default 'targeted',
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),

  constraint route_exceptions_reason_check check (
    reason in (
      'annual_leave', 'sick_day', 'day_off', 'management_meeting',
      'training', 'travel_constraints', 'vehicle_issue', 'area_closure',
      'early_finish', 'weather', 'other'
    )
  ),
  constraint route_exceptions_stores_check check (
    stores_planned >= 0 and stores_visited >= 0
  ),
  -- One exemption per person per day; use upsert to edit.
  constraint route_exceptions_one_per_day unique (user_id, date)
);

create index if not exists route_exceptions_user_date_idx
  on public.route_exceptions (user_id, date desc);

alter table public.route_exceptions enable row level security;

-- Each rep sees and edits only their own rows.
drop policy if exists route_exceptions_own on public.route_exceptions;
create policy route_exceptions_own on public.route_exceptions
  for all to authenticated
  using  (user_id = auth.uid())
  with check (user_id = auth.uid());
