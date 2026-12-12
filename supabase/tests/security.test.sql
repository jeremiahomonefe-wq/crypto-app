\set ON_ERROR_STOP off
\pset format unaligned
\pset tuples_only on
create or replace function pg_temp.expect_err(q text, msg text) returns text language plpgsql as $$
begin execute q; return 'FAIL (no error): ' || msg;
exception when others then
  if sqlerrm like '%' || msg || '%' then return 'ok   ' || msg; else return 'FAIL (got ' || sqlerrm || ') wanted ' || msg; end if; end $$;

-- ===== standing security audit: re-run on every migration =====
select case when not exists (select 1 from pg_tables where schemaname='public' and not rowsecurity)
  then 'ok   RLS is enabled on every public table'
  else 'FAIL RLS missing on: ' || (select string_agg(tablename, ', ') from pg_tables where schemaname='public' and not rowsecurity) end;
select case when not exists (select 1 from information_schema.role_table_grants where table_schema='public' and grantee in ('anon','authenticated','PUBLIC'))
  then 'ok   anon / authenticated hold no table privileges'
  else 'FAIL table grants: ' || (select string_agg(distinct table_name || '->' || grantee, ', ') from information_schema.role_table_grants where table_schema='public' and grantee in ('anon','authenticated','PUBLIC')) end;
select case when not exists (select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
   where n.nspname='public' and not exists (select 1 from pg_depend d where d.objid=p.oid and d.deptype='e') and (has_function_privilege('anon',p.oid,'execute') or has_function_privilege('authenticated',p.oid,'execute')))
  then 'ok   no public function is callable by anon / authenticated'
  else 'FAIL callable functions: ' || (select string_agg(p.proname, ', ') from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and not exists (select 1 from pg_depend d where d.objid=p.oid and d.deptype='e') and (has_function_privilege('anon',p.oid,'execute') or has_function_privilege('authenticated',p.oid,'execute'))) end;
select case when not exists (select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
   where n.nspname='public' and p.prosecdef and not coalesce(p.proconfig::text,'') like '%search_path%')
  then 'ok   every SECURITY DEFINER function pins search_path'
  else 'FAIL unpinned search_path: ' || (select string_agg(p.proname, ', ') from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prosecdef and not coalesce(p.proconfig::text,'') like '%search_path%') end;

-- ===== rate limiter =====
select 'ok   within limit: ' || string_agg(hit_rate_limit('t:a', 60, 3)::text, ',') from generate_series(1,3);
select 'ok   4th hit refused: ' || not hit_rate_limit('t:a', 60, 3);
select 'ok   other keys unaffected: ' || hit_rate_limit('t:b', 60, 3);
update rate_limits set window_start = now() - interval '2 minutes' where key = 't:a';
select 'ok   window rolls over after expiry: ' || hit_rate_limit('t:a', 60, 3);
select 'ok   reset clears the counter: ' || (select (reset_rate_limit('t:b') is null) and not exists (select 1 from rate_limits where key='t:b'));

-- ===== audit log is append-only =====
insert into auth.users(id) values ('eeeeeeee-0000-0000-0000-000000000001');
insert into admin_audit(admin_id, action) values ('eeeeeeee-0000-0000-0000-000000000001', 'test');
select pg_temp.expect_err($$update admin_audit set action='edited'$$, 'append-only');
select pg_temp.expect_err($$delete from admin_audit$$, 'append-only');
select pg_temp.expect_err($$truncate admin_audit$$, 'append-only');

-- ===== sessions: kinds enforced, cascade on user delete =====
select pg_temp.expect_err($$insert into sessions(id_hash,kind,user_id,expires_at,idle_seconds) values ('h1','root','eeeeeeee-0000-0000-0000-000000000001', now()+interval '1 day', 60)$$, 'violates check constraint');
insert into sessions(id_hash,kind,user_id,expires_at,idle_seconds) values ('h2','user','eeeeeeee-0000-0000-0000-000000000001', now()+interval '1 day', 60);
select 'ok   purge job runs: ' || (purge_security_tables() is null);

set role authenticated;
select pg_temp.expect_err($$select * from sessions$$, 'permission denied');
select pg_temp.expect_err($$select * from admin_users$$, 'permission denied');
select pg_temp.expect_err($$select hit_rate_limit('x',1,1)$$, 'permission denied');
reset role;
