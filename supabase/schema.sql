-- St. James the Great AYF Group Gift Exchange Schema
-- Run this in your Supabase SQL Editor

create extension if not exists pgcrypto;

create table if not exists public.participants (
  id uuid primary key default gen_random_uuid(),
  full_name text not null,
  contact text not null unique,
  wishlist text,
  access_code text not null unique,
  created_at timestamptz not null default now()
);

create table if not exists public.exchange_config (
  id integer primary key default 1 check (id = 1),
  status text not null default 'registration_open'
    check (status in ('registration_open', 'paired', 'completed')),
  event_date date not null default '2026-12-17',
  budget_info text,
  announcement text,
  updated_at timestamptz not null default now()
);

insert into public.exchange_config (id, status, event_date)
values (1, 'registration_open', '2026-12-17')
on conflict (id) do nothing;

-- Prevent TOCTOU race condition: enforce registration_open atomically on insert
create or replace function public.ensure_registration_open()
returns trigger
language plpgsql
as $$
declare
  current_status text;
begin
  select status into current_status
  from public.exchange_config
  where id = 1
  for share;

  if current_status is distinct from 'registration_open' then
    raise exception 'REGISTRATION_CLOSED' using errcode = 'P0001';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_ensure_registration_open on public.participants;
create trigger trg_ensure_registration_open
  before insert on public.participants
  for each row
  execute function public.ensure_registration_open();

-- Lock down direct client access; all reads/writes go through Next.js server routes
alter table public.participants enable row level security;
alter table public.exchange_config enable row level security;
