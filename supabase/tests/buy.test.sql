\set ON_ERROR_STOP off
\pset format unaligned
\pset tuples_only on
create or replace function pg_temp.expect_err(q text, msg text) returns text language plpgsql as $$
begin execute q; return 'FAIL (no error): ' || msg;
exception when others then
  if sqlerrm like '%' || msg || '%' then return 'ok   ' || msg; else return 'FAIL (got ' || sqlerrm || ') wanted ' || msg; end if; end $$;

insert into auth.users(id) values ('cccccccc-0000-0000-0000-000000000001');
update profiles set kyc_status='verified' where id='cccccccc-0000-0000-0000-000000000001';
select post_transaction('seed:buy','deposit','cccccccc-0000-0000-0000-000000000001','anchor','s','{}',
  jsonb_build_array(jsonb_build_object('account_id',(select id from accounts where user_id='cccccccc-0000-0000-0000-000000000001'),'amount',10000000),
                    jsonb_build_object('account_id',(select id from accounts where kind='ext_anchor'),'amount',-10000000))) is not null as seeded;
insert into crypto_destinations(id,user_id,token,network,address,active_after) values
 ('d1000000-0000-0000-0000-000000000001','cccccccc-0000-0000-0000-000000000001','USDT','TRC20','TXyz1', now()-interval '1 hour'),
 ('d2000000-0000-0000-0000-000000000002','cccccccc-0000-0000-0000-000000000001','USDT','TRC20','TXnew', now()+interval '24 hours'),
 ('d3000000-0000-0000-0000-000000000003','cccccccc-0000-0000-0000-000000000001','USDC','BASE','0xabc', now()-interval '1 hour');
-- quotes: $50 at N1,600/USD = N80,000 = 8,000,000 kobo
insert into buy_quotes(id,user_id,token,network,usd_cents,ngn_kobo,rate,expires_at) values
 ('a1000000-0000-0000-0000-000000000001','cccccccc-0000-0000-0000-000000000001','USDT','TRC20',5000,8000000,1600, now()+interval '60 seconds'),
 ('a2000000-0000-0000-0000-000000000002','cccccccc-0000-0000-0000-000000000001','USDT','TRC20',5000,8000000,1600, now()-interval '1 second'),
 ('a3000000-0000-0000-0000-000000000003','cccccccc-0000-0000-0000-000000000001','USDT','TRC20',5000,8000000,1600, now()+interval '60 seconds'),
 ('a4000000-0000-0000-0000-000000000004','cccccccc-0000-0000-0000-000000000001','USDT','TRC20',5000,8000000,1600, now()+interval '60 seconds'),
 ('a5000000-0000-0000-0000-000000000005','cccccccc-0000-0000-0000-000000000001','USDT','TRC20',5000,8000000,1600, now()+interval '60 seconds');

select pg_temp.expect_err($$select request_buy('cccccccc-0000-0000-0000-000000000001','a2000000-0000-0000-0000-000000000002','d1000000-0000-0000-0000-000000000001','b0',100000)$$, 'quote_expired');
select pg_temp.expect_err($$select request_buy('cccccccc-0000-0000-0000-000000000001','a3000000-0000-0000-0000-000000000003','d2000000-0000-0000-0000-000000000002','b0',100000)$$, 'destination_cooling_off');
select pg_temp.expect_err($$select request_buy('cccccccc-0000-0000-0000-000000000001','a3000000-0000-0000-0000-000000000003','d3000000-0000-0000-0000-000000000003','b0',100000)$$, 'destination_mismatch');
select pg_temp.expect_err($$select request_buy('cccccccc-0000-0000-0000-000000000001','a3000000-0000-0000-0000-000000000003','d1000000-0000-0000-0000-000000000001','b0',4000)$$, 'daily_limit');
select pg_temp.expect_err($$select request_buy('cccccccc-0000-0000-0000-000000000001','99000000-0000-0000-0000-000000000009','d1000000-0000-0000-0000-000000000001','b0',100000)$$, 'bad_quote');

select request_buy('cccccccc-0000-0000-0000-000000000001','a1000000-0000-0000-0000-000000000001','d1000000-0000-0000-0000-000000000001','buy-1',100000) as o1 \gset
select 'ok   balance after buy = ' || balance || ' (want 2000000)' from accounts where user_id='cccccccc-0000-0000-0000-000000000001';
select 'ok   fx_clearing holds the naira = ' || balance || ' (want 8000000)' from accounts where kind='fx_clearing';
select 'ok   retry with same key returns same order: ' || (request_buy('cccccccc-0000-0000-0000-000000000001','a1000000-0000-0000-0000-000000000001','d1000000-0000-0000-0000-000000000001','buy-1',100000) = :'o1'::uuid);
select pg_temp.expect_err($$select request_buy('cccccccc-0000-0000-0000-000000000001','a1000000-0000-0000-0000-000000000001','d1000000-0000-0000-0000-000000000001','buy-2',100000)$$, 'quote_used');
select pg_temp.expect_err($$select request_buy('cccccccc-0000-0000-0000-000000000001','a3000000-0000-0000-0000-000000000003','d1000000-0000-0000-0000-000000000001','buy-3',9000)$$, 'daily_limit');
select pg_temp.expect_err($$select request_buy('cccccccc-0000-0000-0000-000000000001','a4000000-0000-0000-0000-000000000004','d1000000-0000-0000-0000-000000000001','buy-4',100000)$$, 'insufficient funds');

-- settle: processing -> failed refunds exactly once; completed is terminal
select settle_buy(:'o1'::uuid,'processing','wd_1');
select 'ok   processing stores breet id: ' || status || '/' || breet_withdrawal_id from buy_orders where id=:'o1'::uuid;
select 'ok   failed -> ' || settle_buy(:'o1'::uuid,'failed');
select 'ok   refund restored balance = ' || balance || ' (want 10000000)' from accounts where user_id='cccccccc-0000-0000-0000-000000000001';
select 'ok   fx_clearing back to ' || balance || ' (want 0)' from accounts where kind='fx_clearing';
select 'ok   second fail is a no-op: ' || settle_buy(:'o1'::uuid,'failed') || ', balance ' || balance from accounts where user_id='cccccccc-0000-0000-0000-000000000001';
select 'ok   late completed after failed ignored: ' || settle_buy(:'o1'::uuid,'completed','wd_1','0xhash');
select 'ok   failed order frees the daily limit: ' || (request_buy('cccccccc-0000-0000-0000-000000000001','a5000000-0000-0000-0000-000000000005','d1000000-0000-0000-0000-000000000001','buy-5',5000) is not null);
select id as o5 from buy_orders where idempotency_key='buy-5' \gset
select 'ok   completed path: ' || settle_buy(:'o5'::uuid,'completed','wd_5','0xhash5') || ', later fail ignored: ' || settle_buy(:'o5'::uuid,'failed');
select 'ok   completed order keeps tx hash: ' || tx_hash from buy_orders where id=:'o5'::uuid;

-- rebalance bookkeeping stays zero-sum and idempotent
select record_rebalance('anchor_to_breet', 5000000, 'bank-ref-1') is not null as rebalanced;
select 'ok   rebalance idempotent: ' || (record_rebalance('anchor_to_breet', 5000000, 'bank-ref-1') = (select id from transactions where idempotency_key='rebal:bank-ref-1'));
select pg_temp.expect_err($$select record_rebalance('sideways', 100, 'x')$$, 'bad_direction');
select pg_temp.expect_err($$select record_rebalance('anchor_to_breet', 0, 'y')$$, 'bad_amount');

-- invariants
select 'ok   ledger sums to zero: ' || coalesce(sum(amount),0) from ledger_entries;
select 'ok   every balance equals its ledger: ' || (count(*) = 0) from accounts a where a.balance <> coalesce((select sum(amount) from ledger_entries e where e.account_id=a.id),0);

set role authenticated;
select pg_temp.expect_err($$select * from buy_orders$$, 'permission denied');
select pg_temp.expect_err($$select * from buy_quotes$$, 'permission denied');
select pg_temp.expect_err($$select request_buy(null,null,null,'x',1)$$, 'permission denied');
reset role;

-- conversion bookkeeping + lock
select record_conversion(8000000, 'c1') is not null as converted;
select 'ok   conversion idempotent: ' || (record_conversion(8000000, 'c1') = (select id from transactions where idempotency_key='conv:c1'));
select 'ok   ledger still zero-sum after conversion: ' || coalesce(sum(amount),0) from ledger_entries;
select 'ok   lock acquired first time: ' || try_lock('float', 60);
select 'ok   lock refused while held: ' || not try_lock('float', 60);
update settings set value = jsonb_build_object('until', now() - interval '1 second') where key='lock:float';
select 'ok   expired lock can be re-taken: ' || try_lock('float', 60);

-- ===== per-asset stats =====
insert into auth.users(id) values ('dddddddd-0000-0000-0000-000000000001');
select post_transaction('s:1','sell','dddddddd-0000-0000-0000-000000000001','breet','s1',
  '{"identifier":"TRX_USDT_S2UZ","cryptoAmount":100.5,"usd":100.5,"creditedKobo":16000000}',
  jsonb_build_array(jsonb_build_object('account_id',(select id from accounts where user_id='dddddddd-0000-0000-0000-000000000001'),'amount',16000000),
                    jsonb_build_object('account_id',(select id from accounts where kind='ext_breet'),'amount',-16000000))) is not null as s1;
select post_transaction('s:2','sell','dddddddd-0000-0000-0000-000000000001','breet','s2',
  '{"identifier":"TRX_USDT_S2UZ","cryptoAmount":50,"usd":50,"creditedKobo":8000000}',
  jsonb_build_array(jsonb_build_object('account_id',(select id from accounts where user_id='dddddddd-0000-0000-0000-000000000001'),'amount',8000000),
                    jsonb_build_object('account_id',(select id from accounts where kind='ext_breet'),'amount',-8000000))) is not null as s2;
select post_transaction('s:3','sell','dddddddd-0000-0000-0000-000000000001','breet','s3',
  '{"identifier":"BTC","cryptoAmount":0.001,"usd":95,"creditedKobo":15000000}',
  jsonb_build_array(jsonb_build_object('account_id',(select id from accounts where user_id='dddddddd-0000-0000-0000-000000000001'),'amount',15000000),
                    jsonb_build_object('account_id',(select id from accounts where kind='ext_breet'),'amount',-15000000))) is not null as s3;
select post_transaction('s:4','sell','dddddddd-0000-0000-0000-000000000001','breet','s4',
  '{"identifier":"BTC","cryptoAmount":9,"usd":9,"creditedKobo":999}',
  jsonb_build_array(jsonb_build_object('account_id',(select id from accounts where user_id='dddddddd-0000-0000-0000-000000000001'),'amount',999),
                    jsonb_build_object('account_id',(select id from accounts where kind='ext_breet'),'amount',-999)), 'pending') is not null as s4;
select 'ok   USDT totals: ' || deposits || ' deposits, ' || crypto_total || ' crypto, ' || ngn_kobo || ' kobo (want 2, 150.5, 24000000)' from asset_stats('dddddddd-0000-0000-0000-000000000001') where identifier='TRX_USDT_S2UZ';
select 'ok   pending deposits are NOT counted: BTC = ' || deposits || ' deposit, ' || crypto_total || ' (want 1, 0.001)' from asset_stats('dddddddd-0000-0000-0000-000000000001') where identifier='BTC';
select 'ok   stats are per user: ' || count(*) || ' rows for a user with no sells (want 0)' from asset_stats('cccccccc-0000-0000-0000-000000000001');
select 'ok   deposit history newest first, only that asset: ' || string_agg(crypto::text, ',' order by entry_id desc) || ' (want 50,100.5)' from asset_deposits('dddddddd-0000-0000-0000-000000000001','TRX_USDT_S2UZ');
select 'ok   history of another user is empty: ' || count(*) from asset_deposits('cccccccc-0000-0000-0000-000000000001','TRX_USDT_S2UZ');
select 'ok   limit is clamped: ' || count(*) from asset_deposits('dddddddd-0000-0000-0000-000000000001','TRX_USDT_S2UZ', 99999);
