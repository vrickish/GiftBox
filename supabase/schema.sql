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

create table if not exists public.pairings (
  id uuid primary key default gen_random_uuid(),
  giver_id uuid not null unique references public.participants(id) on delete cascade,
  receiver_id uuid not null unique references public.participants(id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint pairings_no_self_match check (giver_id <> receiver_id)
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

-- Atomically store pairings and transition exchange_config to 'paired'
create or replace function public.generate_gift_pairings(p_pairs jsonb)
returns void
language plpgsql
as $$
declare
  current_status text;
  participant_count integer;
  pair_count integer;
begin
  if p_pairs is null or jsonb_typeof(p_pairs) <> 'array' then
    raise exception 'INVALID_PAIRS_PAYLOAD' using errcode = 'P0001';
  end if;

  select status into current_status
  from public.exchange_config
  where id = 1
  for update;

  if current_status is distinct from 'registration_open' then
    raise exception 'ALREADY_PAIRED' using errcode = 'P0001';
  end if;

  select count(*) into participant_count from public.participants;
  pair_count := jsonb_array_length(p_pairs);

  if participant_count < 2 then
    raise exception 'NOT_ENOUGH_PARTICIPANTS' using errcode = 'P0001';
  end if;

  if pair_count <> participant_count then
    raise exception 'PARTICIPANT_COUNT_MISMATCH' using errcode = 'P0001';
  end if;

  delete from public.pairings where id is not null;

  insert into public.pairings (giver_id, receiver_id)
  select
    (item->>'giver_id')::uuid,
    (item->>'receiver_id')::uuid
  from jsonb_array_elements(p_pairs) as item;

  update public.exchange_config
  set status = 'paired',
      updated_at = now()
  where id = 1;
end;
$$;

-- Atomically clear pairings and reopen registration
create or replace function public.reset_gift_pairings()
returns void
language plpgsql
as $$
begin
  perform 1
  from public.exchange_config
  where id = 1
  for update;

  delete from public.pairings where id is not null;

  update public.exchange_config
  set status = 'registration_open',
      updated_at = now()
  where id = 1;
end;
$$;

-- Restrict RPC execution strictly to service_role
revoke all on function public.generate_gift_pairings(jsonb) from public, anon, authenticated;
grant execute on function public.generate_gift_pairings(jsonb) to service_role;

revoke all on function public.reset_gift_pairings() from public, anon, authenticated;
grant execute on function public.reset_gift_pairings() to service_role;

-- Lock down direct client access; all reads/writes go through Next.js server routes
alter table public.participants enable row level security;
alter table public.exchange_config enable row level security;
alter table public.pairings enable row level security;
