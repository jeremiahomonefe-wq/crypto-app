-- 0004_withdrawals.sql: payout destinations, withdrawals state machine, atomic request/settle,
-- and lockdown of direct client access to tables (all reads/writes go through the encrypted API).

alter table public.bank_accounts
  add column if not exists bank_name text,
  add column if not exists anchor_counterparty_id text,
  add column if not exists active_after timestamptz not null default now(),   -- cooling-off for new payout accounts
  add column if not exists deleted_at timestamptz;

create table public.withdrawals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id),
  bank_account_id uuid not null references public.bank_accounts(id),
  amount bigint not null check (amount > 0),                 -- kobo, what the bank receives
  fee bigint not null default 0 check (fee >= 0),            -- kobo, kept by us
  status text not null default 'pending' check (status in ('pending','processing','completed','failed')),
  anchor_transfer_id text unique,
  transaction_id uuid references public.transactions(id),
  idempotency_key text not null,
  created_at timestamptz not null default now(),
  settled_at timestamptz,
  unique (user_id, idempotency_key)
);
create index withdrawals_user_day_idx on public.withdrawals(user_id, created_at);
create index withdrawals_open_idx on public.withdrawals(created_at) where status in ('pending','processing');
alter table public.withdrawals enable row level security;

-- Atomic: serialises per user, checks destination/limits, debits the ledger, records the withdrawal.
create or replace function public.request_withdrawal(
  p_user uuid, p_bank uuid, p_amount bigint, p_fee bigint, p_idem text, p_daily_limit bigint, p_min bigint
) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_acct uuid; v_anchor uuid; v_rev uuid; v_wd uuid; v_day bigint; v_txn uuid; v_bank bank_accounts;
begin
  if p_amount < p_min then raise exception 'below_minimum'; end if;
  select id into v_acct from accounts where user_id = p_user and kind = 'user_ngn' for update;  -- per-user lock
  if v_acct is null then raise exception 'no_account'; end if;

  select id into v_wd from withdrawals where user_id = p_user and idempotency_key = p_idem;      -- retry-safe
  if found then return v_wd; end if;

  select * into v_bank from bank_accounts where id = p_bank and user_id = p_user and deleted_at is null;
  if not found then raise exception 'bad_destination'; end if;
  if v_bank.active_after > now() then raise exception 'destination_cooling_off'; end if;

  select coalesce(sum(amount), 0) into v_day from withdrawals
   where user_id = p_user and status <> 'failed' and created_at > now() - interval '24 hours';
  if v_day + p_amount > p_daily_limit then raise exception 'daily_limit'; end if;

  select id into v_anchor from accounts where user_id is null and kind = 'ext_anchor';
  select id into v_rev    from accounts where user_id is null and kind = 'revenue_fees';
  v_wd := gen_random_uuid();
  v_txn := post_transaction('wd:' || v_wd, 'withdrawal', p_user, 'anchor', v_wd::text,
    jsonb_build_object('amount', p_amount, 'fee', p_fee),
    jsonb_build_array(
      jsonb_build_object('account_id', v_acct,   'amount', -(p_amount + p_fee)),   -- raises 'insufficient funds'
      jsonb_build_object('account_id', v_anchor, 'amount', p_amount),              -- naira leaves Anchor
      jsonb_build_object('account_id', v_rev,    'amount', p_fee)),
    'pending');
  insert into withdrawals(id, user_id, bank_account_id, amount, fee, transaction_id, idempotency_key)
  values (v_wd, p_user, p_bank, p_amount, p_fee, v_txn, p_idem);
  return v_wd;
end $$;

-- Outcomes: 'processing' | 'completed' | 'failed'. Terminal states never move; failure reverses the ledger once.
create or replace function public.settle_withdrawal(p_id uuid, p_outcome text, p_transfer text default null)
returns text
language plpgsql security definer set search_path = public as $$
declare w withdrawals; v_acct uuid; v_anchor uuid; v_rev uuid;
begin
  select * into w from withdrawals where id = p_id for update;
  if not found then raise exception 'not_found'; end if;
  if w.status in ('completed', 'failed') then return w.status; end if;

  if p_outcome = 'processing' then
    update withdrawals set status = 'processing', anchor_transfer_id = coalesce(p_transfer, anchor_transfer_id) where id = p_id;
    return 'processing';
  elsif p_outcome = 'completed' then
    update withdrawals set status = 'completed', settled_at = now(),
      anchor_transfer_id = coalesce(p_transfer, anchor_transfer_id) where id = p_id;
    update transactions set status = 'completed' where id = w.transaction_id;
    return 'completed';
  elsif p_outcome = 'failed' then
    select id into v_acct   from accounts where user_id = w.user_id and kind = 'user_ngn';
    select id into v_anchor from accounts where user_id is null and kind = 'ext_anchor';
    select id into v_rev    from accounts where user_id is null and kind = 'revenue_fees';
    perform post_transaction('wd:rev:' || p_id, 'reversal', w.user_id, 'anchor', p_id::text,
      jsonb_build_object('withdrawal', p_id),
      jsonb_build_array(
        jsonb_build_object('account_id', v_acct,   'amount',  (w.amount + w.fee)),
        jsonb_build_object('account_id', v_anchor, 'amount', -w.amount),
        jsonb_build_object('account_id', v_rev,    'amount', -w.fee)));
    update withdrawals set status = 'failed', settled_at = now() where id = p_id;
    update transactions set status = 'failed' where id = w.transaction_id;
    return 'failed';
  end if;
  raise exception 'bad_outcome';
end $$;

revoke all on function public.request_withdrawal(uuid,uuid,bigint,bigint,text,bigint,bigint) from public, anon, authenticated;
revoke all on function public.settle_withdrawal(uuid,text,text) from public, anon, authenticated;
grant execute on function public.request_withdrawal(uuid,uuid,bigint,bigint,text,bigint,bigint) to service_role;
grant execute on function public.settle_withdrawal(uuid,text,text) to service_role;

-- LOCKDOWN: the browser never queries tables directly (no Data API reads of balances, BVN data,
-- provider ids...). Everything flows through the encrypted API using the service role.
-- RLS policies from 0001 stay as defence in depth.
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
