-- 0007_auth_admin.sql: server-side sessions, rate limiting, admin accounts + append-only audit, account freeze.

-- Sessions: the browser holds only a random id in an HttpOnly cookie; we store its SHA-256 hash, so a
-- database leak cannot be replayed as a login. kind separates customer and admin sessions.
create table public.sessions (
  id_hash text primary key,
  kind text not null check (kind in ('user','admin')),
  user_id uuid not null references auth.users(id) on delete cascade,
  mfa boolean not null default false,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  expires_at timestamptz not null,            -- absolute lifetime
  idle_seconds int not null,                  -- sliding idle timeout
  revoked_at timestamptz,
  ip text, ua text
);
create index sessions_user_idx on public.sessions(user_id) where revoked_at is null;
alter table public.sessions enable row level security;

-- Fixed-window rate limiter, atomic in one statement. Returns true while within the limit.
create table public.rate_limits (key text primary key, window_start timestamptz not null default now(), hits int not null default 0);
alter table public.rate_limits enable row level security;

create or replace function public.hit_rate_limit(p_key text, p_window_seconds int, p_max int)
returns boolean
language plpgsql security definer set search_path = public as $$
declare v_hits int;
begin
  insert into rate_limits(key, window_start, hits) values (p_key, now(), 1)
  on conflict (key) do update set
    window_start = case when rate_limits.window_start < now() - make_interval(secs => p_window_seconds) then now() else rate_limits.window_start end,
    hits         = case when rate_limits.window_start < now() - make_interval(secs => p_window_seconds) then 1   else rate_limits.hits + 1 end
  returning hits into v_hits;
  return v_hits <= p_max;
end $$;

create or replace function public.reset_rate_limit(p_key text) returns void
language sql security definer set search_path = public as $$ delete from rate_limits where key = p_key; $$;

create or replace function public.purge_security_tables() returns void
language sql security definer set search_path = public as $$
  delete from rate_limits where window_start < now() - interval '1 day';
  delete from sessions where expires_at < now() - interval '1 day' or revoked_at < now() - interval '7 days';
$$;

-- Admins are created ONLY by scripts/create-admin.ts (no self-service enrolment endpoint to attack).
create table public.admin_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null default 'admin' check (role in ('admin','viewer')),
  totp_secret_cipher text not null,           -- encrypted at rest with DATA_KEY
  totp_last_step bigint not null default 0,   -- blocks re-use of a code inside its window
  created_at timestamptz not null default now()
);
alter table public.admin_users enable row level security;

-- Append-only: nobody (not even the service role) can edit or delete audit rows.
create table public.admin_audit (
  id bigint generated always as identity primary key,
  admin_id uuid not null, action text not null, target text, detail jsonb not null default '{}',
  ip text, created_at timestamptz not null default now()
);
alter table public.admin_audit enable row level security;
create or replace function public.audit_is_append_only() returns trigger language plpgsql as $$
begin raise exception 'admin_audit is append-only'; end $$;
create trigger admin_audit_no_update before update or delete on public.admin_audit
  for each row execute function public.audit_is_append_only();
create trigger admin_audit_no_truncate before truncate on public.admin_audit
  for each statement execute function public.audit_is_append_only();

-- Freeze: blocks all money movement for an account (inbound credits still post).
alter table public.profiles
  add column if not exists frozen boolean not null default false,
  add column if not exists frozen_reason text,
  add column if not exists frozen_at timestamptz;

-- One round trip for the dashboard (keeps egress and latency low).
create or replace function public.admin_overview() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'system', (select coalesce(jsonb_object_agg(kind, balance), '{}'::jsonb) from accounts where user_id is null),
    'user_liabilities', (select coalesce(sum(balance), 0) from accounts where kind = 'user_ngn'),
    'users', (select count(*) from profiles),
    'verified', (select count(*) from profiles where kyc_status = 'verified'),
    'frozen', (select count(*) from profiles where frozen),
    'withdrawals_open', (select count(*) from withdrawals where status in ('pending','processing')),
    'withdrawals_review', (select count(*) from withdrawals where needs_review),
    'buys_open', (select count(*) from buy_orders where status in ('pending','processing')),
    'buys_review', (select count(*) from buy_orders where needs_review),
    'alerts_open', (select count(*) from ops_alerts where acknowledged_at is null),
    'webhooks_failed', (select count(*) from webhook_events where status <> 'processed'));
$$;

-- Lock down: only the service role may run these; clients can never call them.
revoke all on function public.hit_rate_limit(text,int,int) from public, anon, authenticated;
revoke all on function public.reset_rate_limit(text) from public, anon, authenticated;
revoke all on function public.purge_security_tables() from public, anon, authenticated;
revoke all on function public.handle_new_user() from public, anon, authenticated;
revoke all on function public.audit_is_append_only() from public, anon, authenticated;
grant execute on function public.hit_rate_limit(text,int,int) to service_role;
grant execute on function public.reset_rate_limit(text) to service_role;
grant execute on function public.purge_security_tables() to service_role;
revoke all on function public.admin_overview() from public, anon, authenticated;
grant execute on function public.admin_overview() to service_role;
revoke all on all tables in schema public from anon, authenticated;
