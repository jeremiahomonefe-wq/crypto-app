\set ON_ERROR_STOP off
\pset format unaligned
\pset tuples_only on
create or replace function pg_temp.expect_err(q text, msg text) returns text language plpgsql as $$
begin execute q; return 'FAIL (no error): ' || msg;
exception when others then
  if sqlerrm like '%' || msg || '%' then return 'ok   ' || msg; else return 'FAIL (got ' || sqlerrm || ') wanted ' || msg; end if; end $$;

-- users: signup trigger creates profile + ngn account
insert into auth.users(id) values ('aaaaaaaa-0000-0000-0000-000000000001'),('bbbbbbbb-0000-0000-0000-000000000002');
select 'ok   signup bootstrap: ' || count(*) || ' user accounts' from accounts where kind='user_ngn';
update profiles set kyc_status='verified';
insert into bank_accounts(id,user_id,bank_code,account_number,account_name,active_after)
 values ('11111111-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-000000000001','000007','0123456789','TEST USER', now()-interval '1 hour'),
        ('22222222-0000-0000-0000-000000000002','aaaaaaaa-0000-0000-0000-000000000001','000007','0123456780','NEW ACCT', now()+interval '24 hours'),
        ('33333333-0000-0000-0000-000000000003','bbbbbbbb-0000-0000-0000-000000000002','000007','0999999999','OTHER USER', now()-interval '1 hour');

-- sell credit: user +1,000,000 kobo (N10,000), contra ext_breet -1,000,000
select post_transaction('breet:trade:1','sell','aaaaaaaa-0000-0000-0000-000000000001','breet','1','{}',
  jsonb_build_array(
   jsonb_build_object('account_id',(select id from accounts where user_id='aaaaaaaa-0000-0000-0000-000000000001'),'amount',1000000),
   jsonb_build_object('account_id',(select id from accounts where kind='ext_breet'),'amount',-1000000))) is not null as posted;
select 'ok   idempotent repost returns same txn: ' || (post_transaction('breet:trade:1','sell','aaaaaaaa-0000-0000-0000-000000000001','breet','1','{}','[]') = (select id from transactions where idempotency_key='breet:trade:1'));
select pg_temp.expect_err($$select post_transaction('bad','sell',null,'x','x','{}','[{"account_id":"00000000-0000-0000-0000-000000000000","amount":5}]')$$, 'sum to zero');
select pg_temp.expect_err($$select post_transaction('bad2','sell',null,'x','x','{}',jsonb_build_array(jsonb_build_object('account_id',(select id from accounts where user_id='bbbbbbbb-0000-0000-0000-000000000002'),'amount',-5),jsonb_build_object('account_id',(select id from accounts where kind='ext_breet'),'amount',5)))$$, 'insufficient funds');

-- withdrawals
select 'ok   withdraw N3,000 + N50 fee -> user balance ' || balance from accounts where user_id='aaaaaaaa-0000-0000-0000-000000000001' and false;
select request_withdrawal('aaaaaaaa-0000-0000-0000-000000000001','11111111-0000-0000-0000-000000000001',300000,5000,'k1',100000000,10000) as wd1 \gset
select 'ok   balance after request = ' || balance || ' (want 695000)' from accounts where user_id='aaaaaaaa-0000-0000-0000-000000000001';
select 'ok   same idempotency key returns same withdrawal: ' || (request_withdrawal('aaaaaaaa-0000-0000-0000-000000000001','11111111-0000-0000-0000-000000000001',300000,5000,'k1',100000000,10000) = :'wd1'::uuid);
select 'ok   balance unchanged by retry = ' || balance from accounts where user_id='aaaaaaaa-0000-0000-0000-000000000001';
select pg_temp.expect_err($$select request_withdrawal('aaaaaaaa-0000-0000-0000-000000000001','22222222-0000-0000-0000-000000000002',10000,0,'k2',100000000,10000)$$, 'destination_cooling_off');
select pg_temp.expect_err($$select request_withdrawal('aaaaaaaa-0000-0000-0000-000000000001','33333333-0000-0000-0000-000000000003',10000,0,'k3',100000000,10000)$$, 'bad_destination');
select pg_temp.expect_err($$select request_withdrawal('aaaaaaaa-0000-0000-0000-000000000001','11111111-0000-0000-0000-000000000001',5000,0,'k4',100000000,10000)$$, 'below_minimum');
select pg_temp.expect_err($$select request_withdrawal('aaaaaaaa-0000-0000-0000-000000000001','11111111-0000-0000-0000-000000000001',2000000,0,'k5',100000000,10000)$$, 'insufficient funds');
select pg_temp.expect_err($$select request_withdrawal('aaaaaaaa-0000-0000-0000-000000000001','11111111-0000-0000-0000-000000000001',200000,0,'k6',400000,10000)$$, 'daily_limit');

-- settle: processing -> failed reverses exactly once; completed is terminal
select settle_withdrawal(:'wd1'::uuid,'processing','trf_1');
select 'ok   status processing, transfer id stored: ' || status || '/' || anchor_transfer_id from withdrawals where id=:'wd1'::uuid;
select 'ok   settle failed -> ' || settle_withdrawal(:'wd1'::uuid,'failed');
select 'ok   balance restored = ' || balance || ' (want 1000000)' from accounts where user_id='aaaaaaaa-0000-0000-0000-000000000001';
select 'ok   second fail is a no-op: ' || settle_withdrawal(:'wd1'::uuid,'failed') || ', balance still ' || balance from accounts where user_id='aaaaaaaa-0000-0000-0000-000000000001';
select 'ok   late "completed" after failed is ignored: ' || settle_withdrawal(:'wd1'::uuid,'completed','trf_1');
select 'ok   failed withdrawals do not count toward daily limit: ' || (request_withdrawal('aaaaaaaa-0000-0000-0000-000000000001','11111111-0000-0000-0000-000000000001',400000,0,'k7',400000,10000) is not null);
select request_withdrawal('aaaaaaaa-0000-0000-0000-000000000001','11111111-0000-0000-0000-000000000001',10000,0,'k8',99999999,10000) as wd2 \gset
select 'ok   completed path: ' || settle_withdrawal(:'wd2'::uuid,'completed','trf_2') || ', then fail ignored: ' || settle_withdrawal(:'wd2'::uuid,'failed');

-- global invariants
select 'ok   ledger sums to zero: ' || coalesce(sum(amount),0) from ledger_entries;
select 'ok   account balances sum to zero: ' || coalesce(sum(balance),0) from accounts;
select 'ok   every balance equals its ledger: ' || (count(*) = 0) from accounts a where a.balance <> coalesce((select sum(amount) from ledger_entries e where e.account_id=a.id),0);

-- lockdown: client roles cannot read anything
set role authenticated;
select pg_temp.expect_err($$select * from profiles$$, 'permission denied');
select pg_temp.expect_err($$select * from accounts$$, 'permission denied');
select pg_temp.expect_err($$select post_transaction('x','sell',null,'x','x','{}','[]')$$, 'permission denied');
reset role;
set role service_role;
select 'ok   service_role can execute request_withdrawal: ' || has_function_privilege('service_role','request_withdrawal(uuid,uuid,bigint,bigint,text,bigint,bigint)','execute');
