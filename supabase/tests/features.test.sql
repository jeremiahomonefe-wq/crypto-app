\set ON_ERROR_STOP off
\pset format unaligned
\pset tuples_only on
create or replace function pg_temp.expect_err(q text, msg text) returns text language plpgsql as $$
begin execute q; return 'FAIL (no error): ' || msg;
exception when others then
  if sqlerrm like '%' || msg || '%' then return 'ok   ' || msg; else return 'FAIL (got ' || sqlerrm || ') wanted ' || msg; end if; end $$;

-- ===== users, referral attribution at signup =====
insert into auth.users(id) values ('f1000000-0000-0000-0000-000000000001');                       -- referrer
select referral_code as rc from profiles where id='f1000000-0000-0000-0000-000000000001' \gset
select 'ok   referral code generated: ' || length(:'rc') || ' chars, upper-case: ' || (:'rc' = upper(:'rc'));
insert into auth.users(id, raw_user_meta_data) values ('f2000000-0000-0000-0000-000000000002', jsonb_build_object('ref', lower(:'rc')));
insert into auth.users(id, raw_user_meta_data) values ('f3000000-0000-0000-0000-000000000003', '{"ref":"NOSUCHCODE"}');
insert into auth.users(id, raw_user_meta_data) values ('f4000000-0000-0000-0000-000000000004', jsonb_build_object('ref', :'rc'));
select 'ok   valid code (any case) links the referrer: ' || (referred_by = 'f1000000-0000-0000-0000-000000000001') from profiles where id='f2000000-0000-0000-0000-000000000002';
select 'ok   unknown code is ignored: ' || (referred_by is null) from profiles where id='f3000000-0000-0000-0000-000000000003';
select pg_temp.expect_err($$update profiles set username='ab' where id='f1000000-0000-0000-0000-000000000001'$$, 'violates check constraint');
select pg_temp.expect_err($$update profiles set username='Has Space' where id='f1000000-0000-0000-0000-000000000001'$$, 'violates check constraint');
update profiles set username='ada_obi' where id='f1000000-0000-0000-0000-000000000001';
select pg_temp.expect_err($$update profiles set username='ada_obi' where id='f2000000-0000-0000-0000-000000000002'$$, 'duplicate key');

-- ===== notifications fire on final states only =====
update profiles set kyc_status='verified';
create temp table acct as select user_id, id from accounts where kind='user_ngn';
select post_transaction('n:dep','deposit','f1000000-0000-0000-0000-000000000001','anchor','d1','{"amountKobo":5000000}',
 jsonb_build_array(jsonb_build_object('account_id',(select id from acct where user_id='f1000000-0000-0000-0000-000000000001'),'amount',5000000),
                   jsonb_build_object('account_id',(select id from accounts where kind='ext_anchor'),'amount',-5000000))) is not null as dep;
select 'ok   completed deposit notifies the customer: ' || count(*) from notifications where user_id='f1000000-0000-0000-0000-000000000001' and data->>'type'='deposit';
insert into bank_accounts(id,user_id,bank_code,account_number,account_name,active_after) values ('b1000000-0000-0000-0000-000000000001','f1000000-0000-0000-0000-000000000001','000014','0123456789','ADA OBI',now()-interval '1 hour');
select request_withdrawal('f1000000-0000-0000-0000-000000000001','b1000000-0000-0000-0000-000000000001',1000000,0,'nw1',999999999,10000) as w1 \gset
select 'ok   pending withdrawal does NOT notify yet: ' || count(*) from notifications where user_id='f1000000-0000-0000-0000-000000000001' and data->>'type'='withdrawal';
select settle_withdrawal(:'w1'::uuid,'completed','t1');
select 'ok   settled withdrawal notifies once: ' || count(*) || ' (' || max(data->>'status') || ')' from notifications where user_id='f1000000-0000-0000-0000-000000000001' and data->>'type'='withdrawal';
select request_withdrawal('f1000000-0000-0000-0000-000000000001','b1000000-0000-0000-0000-000000000001',1000000,0,'nw2',999999999,10000) as w2 \gset
select settle_withdrawal(:'w2'::uuid,'failed');
select 'ok   failed withdrawal notifies, refund (reversal) does not: ' || count(*) filter (where data->>'type'='withdrawal') || ' withdrawal, ' || count(*) filter (where data->>'type'='reversal') || ' reversal' from notifications where user_id='f1000000-0000-0000-0000-000000000001';

-- ===== filtered history =====
select 'ok   no filter, newest first: ' || string_agg(type, ',' order by id desc) from list_entries('f1000000-0000-0000-0000-000000000001', null, null, null, null, null, 50);
select 'ok   type filter: ' || count(*) || ' (want 2 withdrawals)' from list_entries('f1000000-0000-0000-0000-000000000001', array['withdrawal'], null, null, null, null, 50);
select 'ok   status filter: ' || count(*) || ' (want 1 failed)' from list_entries('f1000000-0000-0000-0000-000000000001', null, 'failed', null, null, null, 50);
select 'ok   date range excludes the future: ' || count(*) || ' (want 0)' from list_entries('f1000000-0000-0000-0000-000000000001', null, null, now() + interval '1 day', null, null, 50);
select max(id) as cur from list_entries('f1000000-0000-0000-0000-000000000001', null, null, null, null, null, 50) \gset
select case when count(*) = 1 and max(id) < :cur then 'ok   cursor + limit: exactly 1 older row returned' else 'FAIL cursor + limit: got ' || count(*) end from list_entries('f1000000-0000-0000-0000-000000000001', null, null, null, null, :cur, 1);
select case when count(*) = 3 then 'ok   cursor pages through the rest: 3 older rows' else 'FAIL cursor rest: ' || count(*) end from list_entries('f1000000-0000-0000-0000-000000000001', null, null, null, null, :cur, 50);
select 'ok   isolation: ' || count(*) || ' rows for another user (want 0)' from list_entries('f3000000-0000-0000-0000-000000000003', null, null, null, null, null, 50);
select 'ok   statement is ascending and bounded: ' || (select count(*) from statement_entries('f1000000-0000-0000-0000-000000000001', now() - interval '1 day', now() + interval '1 day')) || ' rows; first is the deposit: ' || (select type from statement_entries('f1000000-0000-0000-0000-000000000001', now() - interval '1 day', now() + interval '1 day') limit 1);
select 'ok   statement outside the range is empty: ' || count(*) from statement_entries('f1000000-0000-0000-0000-000000000001', now() + interval '1 day', now() + interval '2 days');

-- ===== levels: volume counts completed sells + buys only =====
select post_transaction('v:s1','sell','f2000000-0000-0000-0000-000000000002','breet','v1','{"identifier":"BTC","creditedKobo":30000000}',
 jsonb_build_array(jsonb_build_object('account_id',(select id from acct where user_id='f2000000-0000-0000-0000-000000000002'),'amount',30000000), jsonb_build_object('account_id',(select id from accounts where kind='ext_breet'),'amount',-30000000))) is not null as v1;
select post_transaction('v:d1','deposit','f2000000-0000-0000-0000-000000000002','anchor','v2','{}',
 jsonb_build_array(jsonb_build_object('account_id',(select id from acct where user_id='f2000000-0000-0000-0000-000000000002'),'amount',99000000), jsonb_build_object('account_id',(select id from accounts where kind='ext_anchor'),'amount',-99000000))) is not null as v2;
select 'ok   volume ignores plain deposits: ' || user_volume('f2000000-0000-0000-0000-000000000002') || ' (want 30000000)';

-- ===== referral rewards =====
select 'ok   nothing paid below the volume threshold: ' || process_referrals(1000000, 500000, 50000000, 5);
select 'ok   nothing paid when the program is off (bonus 0): ' || process_referrals(0, 0, 0, 5);
select 'ok   paid when the referred customer is verified and has enough volume: ' || process_referrals(1000000, 500000, 30000000, 5) || ' (want 1)';
select 'ok   referrer received the bonus: ' || (select sum(amount) from ledger_entries e join transactions t on t.id=e.txn_id where t.type='reward' and e.account_id=(select id from acct where user_id='f1000000-0000-0000-0000-000000000001')) || ' (want 1000000)';
select 'ok   referee received the welcome bonus: ' || (select sum(amount) from ledger_entries e join transactions t on t.id=e.txn_id where t.type='reward' and e.account_id=(select id from acct where user_id='f2000000-0000-0000-0000-000000000002')) || ' (want 500000)';
select 'ok   running again pays nobody twice: ' || process_referrals(1000000, 500000, 30000000, 5);
select 'ok   promo_expense funded the rewards: ' || (select balance from accounts where kind='promo_expense') || ' (want -1500000)';
select 'ok   reward notifications sent: ' || count(*) from notifications where kind='reward';
update profiles set frozen = true where id='f1000000-0000-0000-0000-000000000001';
select post_transaction('v:s2','sell','f4000000-0000-0000-0000-000000000004','breet','v3','{"identifier":"BTC","creditedKobo":30000000}',
 jsonb_build_array(jsonb_build_object('account_id',(select id from acct where user_id='f4000000-0000-0000-0000-000000000004'),'amount',30000000), jsonb_build_object('account_id',(select id from accounts where kind='ext_breet'),'amount',-30000000))) is not null as v4;
update profiles set kyc_status='verified' where id='f4000000-0000-0000-0000-000000000004';
select 'ok   a frozen referrer earns nothing: ' || process_referrals(1000000, 500000, 30000000, 5);
update profiles set frozen = false where id='f1000000-0000-0000-0000-000000000001';
select 'ok   monthly cap respected (cap 1 already used): ' || process_referrals(1000000, 500000, 30000000, 1);
select 'ok   then paid when under the cap: ' || process_referrals(1000000, 500000, 30000000, 5);

-- ===== support, alerts constraints =====
insert into support_tickets(id,user_id,category,subject) values ('c0000000-0000-0000-0000-000000000001','f1000000-0000-0000-0000-000000000001','support','Help with a deposit');
select pg_temp.expect_err($$insert into support_tickets(user_id,category,subject) values ('f1000000-0000-0000-0000-000000000001','spam','Hello there')$$, 'violates check constraint');
select pg_temp.expect_err($$insert into support_tickets(user_id,category,subject) values ('f1000000-0000-0000-0000-000000000001','support','x')$$, 'violates check constraint');
select pg_temp.expect_err($$insert into support_messages(ticket_id,author,body) values ('c0000000-0000-0000-0000-000000000001','user','')$$, 'violates check constraint');
select pg_temp.expect_err($$insert into support_messages(ticket_id,author,body) values ('c0000000-0000-0000-0000-000000000001','user',repeat('a',1501))$$, 'violates check constraint');
select pg_temp.expect_err($$insert into price_alerts(user_id,identifier,symbol,name,direction,target_usd) values ('f1000000-0000-0000-0000-000000000001','BTC','BTC','Bitcoin','sideways',1)$$, 'violates check constraint');
select pg_temp.expect_err($$insert into price_alerts(user_id,identifier,symbol,name,direction,target_usd) values ('f1000000-0000-0000-0000-000000000001','BTC','BTC','Bitcoin','above',0)$$, 'violates check constraint');
select 'ok   ledger still zero-sum: ' || coalesce(sum(amount),0) from ledger_entries;
select 'ok   every balance equals its ledger: ' || (count(*) = 0) from accounts a where a.balance <> coalesce((select sum(amount) from ledger_entries e where e.account_id=a.id),0);
set role authenticated;
select pg_temp.expect_err($$select * from notifications$$, 'permission denied');
select pg_temp.expect_err($$select * from support_tickets$$, 'permission denied');
select pg_temp.expect_err($$select user_volume('f1000000-0000-0000-0000-000000000001')$$, 'permission denied');
reset role;
