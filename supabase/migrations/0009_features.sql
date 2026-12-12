-- 0009_features.sql: notifications, filtered history + statements, rewards/levels/referrals, support tickets, price alerts.

-- ---------- ledger vocabulary ----------
alter table public.accounts drop constraint if exists accounts_kind_check;
alter table public.accounts add constraint accounts_kind_check
  check (kind in ('user_ngn','ext_breet','ext_anchor','revenue_fees','fx_clearing','promo_expense'));
insert into public.accounts(kind, allow_negative) values ('promo_expense', true) on conflict do nothing;
alter table public.transactions drop constraint if exists transactions_type_check;
alter table public.transactions add constraint transactions_type_check
  check (type in ('sell','buy','deposit','withdrawal','rebalance','fee','reversal','reward'));

-- ---------- profile: username, referral code, who referred me ----------
alter table public.profiles
  add column if not exists username text unique check (username ~ '^[a-z0-9_]{3,20}$'),
  add column if not exists referral_code text unique not null default substr(replace(upper(gen_random_uuid()::text), '-', ''), 1, 10),
  add column if not exists referred_by uuid references public.profiles(id),
  add column if not exists referred_at timestamptz;

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_ref uuid;
begin
  select id into v_ref from profiles
   where referral_code = upper(left(coalesce(new.raw_user_meta_data->>'ref', ''), 10)) and id <> new.id limit 1;
  insert into profiles(id, referred_by, referred_at) values (new.id, v_ref, case when v_ref is not null then now() end);
  insert into accounts(user_id, kind) values (new.id, 'user_ngn');
  return new;
end $$;
revoke all on function public.handle_new_user() from public, anon, authenticated;

-- ---------- notifications ----------
create table public.notifications (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null,                           -- txn | security | support | price_alert | reward
  data jsonb not null default '{}',             -- structured; the server formats the words
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index notifications_user_idx on public.notifications(user_id, id desc);
alter table public.notifications enable row level security;

-- Every transaction that reaches a final state tells the customer, whatever path got it there
-- (webhook, sweep, or an admin settlement). Reversals are skipped: the original item already says "failed".
create or replace function public.notify_txn() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.user_id is null or new.type not in ('deposit','sell','withdrawal','buy','reward') then return new; end if;
  if new.status in ('completed','failed') and (tg_op = 'INSERT' or old.status is distinct from new.status) then
    insert into notifications(user_id, kind, data)
    values (new.user_id, case when new.type = 'reward' then 'reward' else 'txn' end,
            jsonb_build_object('type', new.type, 'status', new.status, 'txn', new.id, 'meta', new.meta));
  end if;
  return new;
end $$;
create trigger transactions_notify after insert or update of status on public.transactions
  for each row execute function public.notify_txn();

-- ---------- filtered history + statements ----------
create or replace function public.list_entries(
  p_user uuid, p_types text[], p_status text, p_from timestamptz, p_to timestamptz, p_before bigint, p_limit int default 20
) returns table(id bigint, amount bigint, balance_after bigint, created_at timestamptz, type text, status text)
language sql stable security definer set search_path = public as $$
  select e.id, e.amount, e.balance_after, e.created_at, t.type, t.status
  from ledger_entries e
  join accounts a on a.id = e.account_id and a.user_id = p_user and a.kind = 'user_ngn'
  join transactions t on t.id = e.txn_id
  where t.type <> 'rebalance'
    and (p_types is null or t.type = any(p_types))
    and (p_status is null or t.status = p_status)
    and (p_from is null or e.created_at >= p_from) and (p_to is null or e.created_at < p_to)
    and (p_before is null or e.id < p_before)
  order by e.id desc
  limit least(greatest(p_limit, 1), 100)
$$;

create or replace function public.statement_entries(p_user uuid, p_from timestamptz, p_to timestamptz)
returns table(id bigint, amount bigint, balance_after bigint, created_at timestamptz, type text, status text, meta jsonb, txn_id uuid)
language sql stable security definer set search_path = public as $$
  select e.id, e.amount, e.balance_after, e.created_at, t.type, t.status, t.meta, t.id
  from ledger_entries e
  join accounts a on a.id = e.account_id and a.user_id = p_user and a.kind = 'user_ngn'
  join transactions t on t.id = e.txn_id
  where e.created_at >= p_from and e.created_at < p_to and t.type <> 'rebalance'
  order by e.id asc
  limit 5000
$$;

-- ---------- levels: trading volume (completed sells + buys), 1 point per N1,000 ----------
create or replace function public.user_volume(p_user uuid) returns bigint
language sql stable security definer set search_path = public as $$
  select coalesce(sum(abs(e.amount)), 0)::bigint
  from ledger_entries e
  join accounts a on a.id = e.account_id and a.user_id = p_user and a.kind = 'user_ngn'
  join transactions t on t.id = e.txn_id
  where t.type in ('sell','buy') and t.status = 'completed'
$$;

-- ---------- referrals: paid once per referred customer, only for real, verified, active customers ----------
create table public.referral_rewards (
  referee_id uuid primary key references public.profiles(id),
  referrer_id uuid not null references public.profiles(id),
  amount bigint not null, created_at timestamptz not null default now()
);
create index referral_rewards_referrer_idx on public.referral_rewards(referrer_id, created_at);
alter table public.referral_rewards enable row level security;

create or replace function public.process_referrals(p_bonus_referrer bigint, p_bonus_referee bigint, p_min_volume bigint, p_monthly_cap int)
returns int
language plpgsql security definer set search_path = public as $$
declare r record; v_promo uuid; v_a uuid; v_b uuid; n int := 0;
begin
  if p_bonus_referrer <= 0 then return 0; end if;
  select id into v_promo from accounts where user_id is null and kind = 'promo_expense';
  for r in
    select c.id as referee, c.referred_by as referrer from profiles c
    join profiles p on p.id = c.referred_by
    where c.referred_by is not null and c.kyc_status = 'verified' and not c.frozen
      and p.kyc_status = 'verified' and not p.frozen
      and not exists (select 1 from referral_rewards x where x.referee_id = c.id)
      and (select count(*) from referral_rewards x where x.referrer_id = p.id and x.created_at > now() - interval '30 days') < p_monthly_cap
      and user_volume(c.id) >= p_min_volume
    limit 200
  loop
    select id into v_a from accounts where user_id = r.referrer and kind = 'user_ngn' for update;
    perform post_transaction('ref:referrer:' || r.referee, 'reward', r.referrer, 'promo', r.referee::text,
      jsonb_build_object('kind', 'referral', 'amountKobo', p_bonus_referrer),
      jsonb_build_array(jsonb_build_object('account_id', v_a, 'amount', p_bonus_referrer), jsonb_build_object('account_id', v_promo, 'amount', -p_bonus_referrer)));
    if p_bonus_referee > 0 then
      select id into v_b from accounts where user_id = r.referee and kind = 'user_ngn' for update;
      perform post_transaction('ref:referee:' || r.referee, 'reward', r.referee, 'promo', r.referee::text,
        jsonb_build_object('kind', 'welcome', 'amountKobo', p_bonus_referee),
        jsonb_build_array(jsonb_build_object('account_id', v_b, 'amount', p_bonus_referee), jsonb_build_object('account_id', v_promo, 'amount', -p_bonus_referee)));
    end if;
    insert into referral_rewards(referee_id, referrer_id, amount) values (r.referee, r.referrer, p_bonus_referrer);
    n := n + 1;
  end loop;
  return n;
end $$;

-- ---------- support + suggestions ----------
create table public.support_tickets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  category text not null check (category in ('support','suggestion','account_deletion')),
  subject text not null check (char_length(subject) between 3 and 120),
  status text not null default 'open' check (status in ('open','answered','closed')),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index support_tickets_user_idx on public.support_tickets(user_id, updated_at desc);
create index support_tickets_status_idx on public.support_tickets(status, updated_at desc);
create table public.support_messages (
  id bigint generated always as identity primary key,
  ticket_id uuid not null references public.support_tickets(id) on delete cascade,
  author text not null check (author in ('user','admin')), admin_id uuid,
  body text not null check (char_length(body) between 1 and 1500),
  created_at timestamptz not null default now()
);
create index support_messages_ticket_idx on public.support_messages(ticket_id, id);
alter table public.support_tickets enable row level security;
alter table public.support_messages enable row level security;

-- ---------- prices + alerts ----------
create table public.price_snapshots (identifier text not null, usd numeric(24,8) not null, at timestamptz not null default now());
create index price_snapshots_idx on public.price_snapshots(identifier, at desc);
alter table public.price_snapshots enable row level security;
create table public.price_alerts (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  identifier text not null, symbol text not null, name text not null,
  direction text not null check (direction in ('above','below')),
  target_usd numeric(24,8) not null check (target_usd > 0),
  created_at timestamptz not null default now(), triggered_at timestamptz
);
create index price_alerts_open_idx on public.price_alerts(identifier) where triggered_at is null;
create index price_alerts_user_idx on public.price_alerts(user_id, id desc);
alter table public.price_alerts enable row level security;

-- ---------- lock down ----------
revoke all on function public.notify_txn() from public, anon, authenticated;
revoke all on function public.list_entries(uuid,text[],text,timestamptz,timestamptz,bigint,int) from public, anon, authenticated;
revoke all on function public.statement_entries(uuid,timestamptz,timestamptz) from public, anon, authenticated;
revoke all on function public.user_volume(uuid) from public, anon, authenticated;
revoke all on function public.process_referrals(bigint,bigint,bigint,int) from public, anon, authenticated;
grant execute on function public.list_entries(uuid,text[],text,timestamptz,timestamptz,bigint,int) to service_role;
grant execute on function public.statement_entries(uuid,timestamptz,timestamptz) to service_role;
grant execute on function public.user_volume(uuid) to service_role;
grant execute on function public.process_referrals(bigint,bigint,bigint,int) to service_role;
revoke all on all tables in schema public from anon, authenticated;
