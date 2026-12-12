-- 0008_asset_stats.sql: per-asset totals (received / converted to naira) and per-asset deposit history.
-- Both read completed 'sell' transactions, which record meta.identifier (Breet asset identifier),
-- meta.cryptoAmount, meta.usd and meta.creditedKobo at the moment the deposit is credited.

create index if not exists transactions_sell_idx on public.transactions(user_id, type, status);

create or replace function public.asset_stats(p_user uuid)
returns table(identifier text, deposits bigint, crypto_total numeric, usd_total numeric, ngn_kobo bigint)
language sql stable security definer set search_path = public as $$
  select t.meta->>'identifier',
         count(*),
         coalesce(sum(nullif(t.meta->>'cryptoAmount','')::numeric), 0),
         coalesce(sum(nullif(t.meta->>'usd','')::numeric), 0),
         coalesce(sum(nullif(t.meta->>'creditedKobo','')::bigint), 0)
  from transactions t
  where t.user_id = p_user and t.type = 'sell' and t.status = 'completed' and t.meta ? 'identifier'
  group by 1
$$;

create or replace function public.asset_deposits(p_user uuid, p_identifier text, p_limit int default 10)
returns table(entry_id bigint, amount bigint, created_at timestamptz, crypto numeric)
language sql stable security definer set search_path = public as $$
  select e.id, e.amount, e.created_at, nullif(t.meta->>'cryptoAmount','')::numeric
  from ledger_entries e
  join accounts a on a.id = e.account_id and a.user_id = p_user and a.kind = 'user_ngn'
  join transactions t on t.id = e.txn_id
  where t.type = 'sell' and t.status = 'completed' and t.meta->>'identifier' = p_identifier
  order by e.id desc
  limit least(greatest(p_limit, 1), 50)
$$;

revoke all on function public.asset_stats(uuid) from public, anon, authenticated;
revoke all on function public.asset_deposits(uuid, text, int) from public, anon, authenticated;
grant execute on function public.asset_stats(uuid) to service_role;
grant execute on function public.asset_deposits(uuid, text, int) to service_role;
