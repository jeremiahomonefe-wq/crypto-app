-- 0001_core_ledger.sql
-- Core schema: profiles/KYC, double-entry NGN ledger, webhook log.
-- All money is stored in kobo (bigint). All writes go through the backend (service role).

-- (no extensions needed: gen_random_uuid() is built into Postgres 13+; avoiding pgcrypto keeps its helper
-- functions out of the public schema where the API roles could call them)

-- ---------- Profiles & KYC ----------
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  phone text,
  kyc_status text not null default 'none'
    check (kyc_status in ('none','pending','verified','failed')),
  kyc_confidence numeric(5,2),          -- Dojah selfie match score (no selfie is stored)
  kyc_verified_at timestamptz,
  bvn_cipher text,                      -- BVN encrypted by the backend before insert
  bvn_hash text unique,                 -- HMAC(BVN): blocks one BVN on many accounts
  bvn_last4 text,
  anchor_customer_id text unique,
  created_at timestamptz not null default now()
);

create table public.virtual_accounts (          -- Anchor naira collection accounts
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  anchor_ref text unique not null,
  account_number text unique not null,
  bank_name text,
  created_at timestamptz not null default now()
);

create table public.deposit_addresses (         -- Breet crypto deposit addresses
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  asset text not null,
  network text not null,
  address text not null,
  breet_ref text,
  created_at timestamptz not null default now(),
  unique (user_id, asset, network),
  unique (asset, network, address)
);

create table public.bank_accounts (             -- payout destinations (name-enquiry verified)
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  bank_code text not null,
  account_number text not null,
  account_name text not null,
  created_at timestamptz not null default now(),
  unique (user_id, bank_code, account_number)
);

-- ---------- Ledger ----------
-- Convention: user balances are what we OWE the user (>= 0).
-- ext_breet / ext_anchor are contra accounts: balance = -(naira actually held there).
-- Every transaction's entries sum to zero.
create table public.accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('user_ngn','ext_breet','ext_anchor','revenue_fees')),
  balance bigint not null default 0,
  allow_negative boolean not null default false,
  created_at timestamptz not null default now()
);
create unique index accounts_user_kind_uq on public.accounts(user_id, kind) where user_id is not null;
create unique index accounts_system_kind_uq on public.accounts(kind) where user_id is null;

insert into public.accounts(kind, allow_negative) values
  ('ext_breet', true), ('ext_anchor', true), ('revenue_fees', true);

create table public.transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id),
  type text not null check (type in ('sell','buy','deposit','withdrawal','rebalance','fee','reversal')),
  status text not null default 'completed' check (status in ('pending','completed','failed')),
  idempotency_key text not null unique,
  provider text,
  provider_ref text,
  meta jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index transactions_user_created_idx on public.transactions(user_id, created_at desc);

create table public.ledger_entries (
  id bigint generated always as identity primary key,
  txn_id uuid not null references public.transactions(id),
  account_id uuid not null references public.accounts(id),
  amount bigint not null,               -- signed, kobo
  balance_after bigint not null,
  created_at timestamptz not null default now()
);
create index ledger_entries_account_idx on public.ledger_entries(account_id, id desc);

-- ---------- Webhook log (respond fast, process after) ----------
create table public.webhook_events (
  id bigint generated always as identity primary key,
  provider text not null check (provider in ('breet','anchor','dojah')),
  event_id text not null,
  payload jsonb not null,
  status text not null default 'received' check (status in ('received','processed','failed')),
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  unique (provider, event_id)           -- duplicate deliveries are ignored
);
create index webhook_events_pending_idx on public.webhook_events(received_at) where status <> 'processed';

-- ---------- Atomic, idempotent posting (one round trip) ----------
create or replace function public.post_transaction(
  p_idem text, p_type text, p_user uuid, p_provider text, p_ref text,
  p_meta jsonb, p_entries jsonb, p_status text default 'completed'
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_txn uuid; v_sum bigint; v_e jsonb; v_bal bigint; v_neg boolean;
begin
  select id into v_txn from transactions where idempotency_key = p_idem;
  if found then return v_txn; end if;

  select coalesce(sum((x->>'amount')::bigint), 0) into v_sum from jsonb_array_elements(p_entries) x;
  if v_sum <> 0 then raise exception 'entries must sum to zero (got %)', v_sum; end if;

  insert into transactions(user_id, type, status, idempotency_key, provider, provider_ref, meta)
  values (p_user, p_type, p_status, p_idem, p_provider, p_ref, coalesce(p_meta, '{}'))
  on conflict (idempotency_key) do nothing
  returning id into v_txn;
  if v_txn is null then
    select id into v_txn from transactions where idempotency_key = p_idem;
    return v_txn;
  end if;

  -- lock accounts in a stable order to avoid deadlocks
  for v_e in select value from jsonb_array_elements(p_entries) order by (value->>'account_id')::uuid loop
    update accounts set balance = balance + (v_e->>'amount')::bigint
    where id = (v_e->>'account_id')::uuid
    returning balance, allow_negative into v_bal, v_neg;
    if not found then raise exception 'unknown account %', v_e->>'account_id'; end if;
    if v_bal < 0 and not v_neg then raise exception 'insufficient funds'; end if;
    insert into ledger_entries(txn_id, account_id, amount, balance_after)
    values (v_txn, (v_e->>'account_id')::uuid, (v_e->>'amount')::bigint, v_bal);
  end loop;
  return v_txn;
end $$;

revoke all on function public.post_transaction(text,text,uuid,text,text,jsonb,jsonb,text) from public, anon, authenticated;
grant execute on function public.post_transaction(text,text,uuid,text,text,jsonb,jsonb,text) to service_role;

-- ---------- New user bootstrap ----------
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profiles(id) values (new.id);
  insert into accounts(user_id, kind) values (new.id, 'user_ngn');
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------- RLS: users read only their own rows; no client writes ----------
alter table public.profiles enable row level security;
alter table public.virtual_accounts enable row level security;
alter table public.deposit_addresses enable row level security;
alter table public.bank_accounts enable row level security;
alter table public.accounts enable row level security;
alter table public.transactions enable row level security;
alter table public.ledger_entries enable row level security;
alter table public.webhook_events enable row level security;   -- no policies: service role only

create policy own_profile on public.profiles for select using (id = (select auth.uid()));
create policy own_va on public.virtual_accounts for select using (user_id = (select auth.uid()));
create policy own_addr on public.deposit_addresses for select using (user_id = (select auth.uid()));
create policy own_banks on public.bank_accounts for select using (user_id = (select auth.uid()));
create policy own_account on public.accounts for select using (user_id = (select auth.uid()));
create policy own_txn on public.transactions for select using (user_id = (select auth.uid()));
create policy own_entries on public.ledger_entries for select using (
  account_id in (select id from public.accounts where user_id = (select auth.uid()))
);

-- Hide BVN columns from clients entirely
revoke select on public.profiles from anon, authenticated;
grant select (id, full_name, phone, kyc_status, kyc_confidence, kyc_verified_at,
              bvn_last4, anchor_customer_id, created_at)
  on public.profiles to authenticated;
