-- 0006_buy_float.sql: naira -> crypto (buy) orders paid from Breet's USD float, plus float bookkeeping.
-- Ledger stays NGN-only: a buy moves the user's naira into `fx_clearing` (naira we earned selling USD).

alter table public.accounts drop constraint if exists accounts_kind_check;
alter table public.accounts add constraint accounts_kind_check
  check (kind in ('user_ngn','ext_breet','ext_anchor','revenue_fees','fx_clearing'));
insert into public.accounts(kind, allow_negative) values ('fx_clearing', true);

create table public.settings (key text primary key, value jsonb not null, updated_at timestamptz not null default now());
alter table public.settings enable row level security;

create table public.ops_alerts (
  id bigint generated always as identity primary key,
  kind text not null, detail jsonb not null default '{}',
  created_at timestamptz not null default now(), acknowledged_at timestamptz
);
create index ops_alerts_open_idx on public.ops_alerts(kind, created_at) where acknowledged_at is null;
alter table public.ops_alerts enable row level security;

create table public.float_conversions (          -- every NGN->USD conversion at Breet and the rate we measured
  id bigint generated always as identity primary key,
  ngn_kobo bigint not null, usd_cents bigint not null, rate numeric(20,6) not null,
  accepted boolean not null default true, created_at timestamptz not null default now()
);
alter table public.float_conversions enable row level security;

-- Saved crypto payout addresses (irreversible sends => same cooling-off as bank accounts).
create table public.crypto_destinations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  token text not null, network text not null, address text not null,
  active_after timestamptz not null default now(), deleted_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, token, network, address)
);
alter table public.crypto_destinations enable row level security;

create table public.buy_quotes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  token text not null, network text not null,
  usd_cents bigint not null check (usd_cents > 0),
  ngn_kobo bigint not null check (ngn_kobo > 0),
  rate numeric(20,6) not null,                    -- NGN per USD, spread included
  expires_at timestamptz not null, used_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.buy_quotes enable row level security;

create table public.buy_orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id),
  quote_id uuid not null unique references public.buy_quotes(id),
  destination_id uuid not null references public.crypto_destinations(id),
  token text not null, network text not null, address text not null,
  usd_cents bigint not null, ngn_kobo bigint not null,
  status text not null default 'pending' check (status in ('pending','processing','completed','failed')),
  breet_withdrawal_id text unique, tx_hash text,
  transaction_id uuid references public.transactions(id),
  idempotency_key text not null,
  needs_review boolean not null default false, review_note text,
  created_at timestamptz not null default now(), settled_at timestamptz,
  unique (user_id, idempotency_key)
);
create index buy_orders_open_idx on public.buy_orders(created_at) where status in ('pending','processing');
create index buy_orders_user_day_idx on public.buy_orders(user_id, created_at);
alter table public.buy_orders enable row level security;

-- Atomic: lock user, validate quote + destination + daily limit, debit naira, record the order.
create or replace function public.request_buy(
  p_user uuid, p_quote uuid, p_dest uuid, p_idem text, p_daily_limit_cents bigint
) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_acct uuid; v_fx uuid; v_q buy_quotes; v_d crypto_destinations; v_day bigint; v_order uuid; v_txn uuid;
begin
  select id into v_acct from accounts where user_id = p_user and kind = 'user_ngn' for update;   -- per-user lock
  if v_acct is null then raise exception 'no_account'; end if;

  select id into v_order from buy_orders where user_id = p_user and idempotency_key = p_idem;    -- retry-safe
  if found then return v_order; end if;

  select * into v_q from buy_quotes where id = p_quote and user_id = p_user for update;
  if not found then raise exception 'bad_quote'; end if;
  if v_q.used_at is not null then raise exception 'quote_used'; end if;
  if v_q.expires_at < now() then raise exception 'quote_expired'; end if;

  select * into v_d from crypto_destinations where id = p_dest and user_id = p_user and deleted_at is null;
  if not found then raise exception 'bad_destination'; end if;
  if v_d.active_after > now() then raise exception 'destination_cooling_off'; end if;
  if v_d.token <> v_q.token or v_d.network <> v_q.network then raise exception 'destination_mismatch'; end if;

  select coalesce(sum(usd_cents), 0) into v_day from buy_orders
   where user_id = p_user and status <> 'failed' and created_at > now() - interval '24 hours';
  if v_day + v_q.usd_cents > p_daily_limit_cents then raise exception 'daily_limit'; end if;

  select id into v_fx from accounts where user_id is null and kind = 'fx_clearing';
  v_order := gen_random_uuid();
  v_txn := post_transaction('buy:' || v_order, 'buy', p_user, 'breet', v_order::text,
    jsonb_build_object('usd_cents', v_q.usd_cents, 'rate', v_q.rate, 'token', v_q.token, 'network', v_q.network),
    jsonb_build_array(
      jsonb_build_object('account_id', v_acct, 'amount', -v_q.ngn_kobo),                    -- raises 'insufficient funds'
      jsonb_build_object('account_id', v_fx,   'amount',  v_q.ngn_kobo)),
    'pending');
  update buy_quotes set used_at = now() where id = p_quote;
  insert into buy_orders(id, user_id, quote_id, destination_id, token, network, address, usd_cents, ngn_kobo, transaction_id, idempotency_key)
  values (v_order, p_user, p_quote, p_dest, v_q.token, v_q.network, v_d.address, v_q.usd_cents, v_q.ngn_kobo, v_txn, p_idem);
  return v_order;
end $$;

-- Outcomes: processing | completed | failed. Terminal states never move; failure refunds exactly once.
create or replace function public.settle_buy(p_id uuid, p_outcome text, p_breet_id text default null, p_tx_hash text default null)
returns text
language plpgsql security definer set search_path = public as $$
declare o buy_orders; v_acct uuid; v_fx uuid;
begin
  select * into o from buy_orders where id = p_id for update;
  if not found then raise exception 'not_found'; end if;
  if o.status in ('completed', 'failed') then return o.status; end if;

  if p_outcome = 'processing' then
    update buy_orders set status = 'processing', breet_withdrawal_id = coalesce(p_breet_id, breet_withdrawal_id) where id = p_id;
    return 'processing';
  elsif p_outcome = 'completed' then
    update buy_orders set status = 'completed', settled_at = now(), tx_hash = coalesce(p_tx_hash, tx_hash),
      breet_withdrawal_id = coalesce(p_breet_id, breet_withdrawal_id) where id = p_id;
    update transactions set status = 'completed' where id = o.transaction_id;
    return 'completed';
  elsif p_outcome = 'failed' then
    select id into v_acct from accounts where user_id = o.user_id and kind = 'user_ngn';
    select id into v_fx   from accounts where user_id is null and kind = 'fx_clearing';
    perform post_transaction('buy:rev:' || p_id, 'reversal', o.user_id, 'breet', p_id::text,
      jsonb_build_object('buy', p_id),
      jsonb_build_array(jsonb_build_object('account_id', v_acct, 'amount', o.ngn_kobo),
                        jsonb_build_object('account_id', v_fx,   'amount', -o.ngn_kobo)));
    update buy_orders set status = 'failed', settled_at = now() where id = p_id;
    update transactions set status = 'failed' where id = o.transaction_id;
    return 'failed';
  end if;
  raise exception 'bad_outcome';
end $$;

-- Ops: record naira moved between Anchor and Breet (bank transfers done outside the app).
create or replace function public.record_rebalance(p_direction text, p_amount bigint, p_ref text)
returns uuid
language plpgsql security definer set search_path = public as $$
declare v_a uuid; v_b uuid; s bigint;
begin
  if p_amount <= 0 then raise exception 'bad_amount'; end if;
  select id into v_a from accounts where user_id is null and kind = 'ext_anchor';
  select id into v_b from accounts where user_id is null and kind = 'ext_breet';
  s := case p_direction when 'anchor_to_breet' then 1 when 'breet_to_anchor' then -1 else null end;
  if s is null then raise exception 'bad_direction'; end if;
  -- contra accounts: naira leaving Anchor raises ext_anchor, arriving at Breet lowers ext_breet
  return post_transaction('rebal:' || p_ref, 'rebalance', null, 'ops', p_ref, '{}',
    jsonb_build_array(jsonb_build_object('account_id', v_a, 'amount',  s * p_amount),
                      jsonb_build_object('account_id', v_b, 'amount', -s * p_amount)));
end $$;

revoke all on function public.request_buy(uuid,uuid,uuid,text,bigint) from public, anon, authenticated;
revoke all on function public.settle_buy(uuid,text,text,text) from public, anon, authenticated;
revoke all on function public.record_rebalance(text,bigint,text) from public, anon, authenticated;
grant execute on function public.request_buy(uuid,uuid,uuid,text,bigint) to service_role;
grant execute on function public.settle_buy(uuid,text,text,text) to service_role;
grant execute on function public.record_rebalance(text,bigint,text) to service_role;
revoke all on all tables in schema public from anon, authenticated;

-- Naira consumed by an NGN->USD conversion at Breet: Breet naira holdings fall, fx_clearing is spent.
create or replace function public.record_conversion(p_ngn_kobo bigint, p_ref text)
returns uuid
language plpgsql security definer set search_path = public as $$
declare v_b uuid; v_fx uuid;
begin
  if p_ngn_kobo <= 0 then raise exception 'bad_amount'; end if;
  select id into v_b  from accounts where user_id is null and kind = 'ext_breet';
  select id into v_fx from accounts where user_id is null and kind = 'fx_clearing';
  return post_transaction('conv:' || p_ref, 'rebalance', null, 'breet', p_ref, '{}',
    jsonb_build_array(jsonb_build_object('account_id', v_b,  'amount',  p_ngn_kobo),
                      jsonb_build_object('account_id', v_fx, 'amount', -p_ngn_kobo)));
end $$;

-- Cross-instance lock for cron jobs (true = you hold it for p_seconds).
create or replace function public.try_lock(p_key text, p_seconds int)
returns boolean
language plpgsql security definer set search_path = public as $$
begin
  insert into settings(key, value, updated_at)
  values ('lock:' || p_key, jsonb_build_object('until', now() + make_interval(secs => p_seconds)), now())
  on conflict (key) do update set value = excluded.value, updated_at = now()
    where (settings.value->>'until')::timestamptz < now();
  return found;
end $$;

revoke all on function public.record_conversion(bigint,text) from public, anon, authenticated;
revoke all on function public.try_lock(text,int) from public, anon, authenticated;
grant execute on function public.record_conversion(bigint,text) to service_role;
grant execute on function public.try_lock(text,int) to service_role;
