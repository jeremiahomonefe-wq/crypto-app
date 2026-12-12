-- 0002_kyc_pin.sql: KYC bookkeeping, Anchor ids, transaction PIN with atomic lockout.

alter table public.profiles
  add column if not exists kyc_attempts int not null default 0,
  add column if not exists kyc_locked_until timestamptz,
  add column if not exists kyc_data_cipher text,            -- encrypted identity blob (name, dob, phone, ...)
  add column if not exists anchor_deposit_account_id text;

-- Service-role only: RLS on, no policies.
create table public.user_security (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  pin_hash text,
  pin_attempts int not null default 0,
  pin_locked_until timestamptz,
  pin_updated_at timestamptz
);
alter table public.user_security enable row level security;

-- Atomic counters: concurrent guesses cannot slip past the lockout.
create or replace function public.register_pin_failure(p_uid uuid, p_max int default 5, p_lock_minutes int default 15)
returns table(attempts int, locked_until timestamptz)
language sql security definer set search_path = public as $$
  update user_security s set
    pin_attempts = case when s.pin_attempts + 1 >= p_max then 0 else s.pin_attempts + 1 end,
    pin_locked_until = case when s.pin_attempts + 1 >= p_max
                            then now() + make_interval(mins => p_lock_minutes) else s.pin_locked_until end
  where s.user_id = p_uid
  returning s.pin_attempts, s.pin_locked_until;
$$;

create or replace function public.register_kyc_failure(p_uid uuid, p_max int default 3, p_lock_minutes int default 60)
returns table(attempts int, locked_until timestamptz)
language sql security definer set search_path = public as $$
  update profiles p set
    kyc_attempts = case when p.kyc_attempts + 1 >= p_max then 0 else p.kyc_attempts + 1 end,
    kyc_status = case when p.kyc_status = 'none' then 'failed' else p.kyc_status end,
    kyc_locked_until = case when p.kyc_attempts + 1 >= p_max
                            then now() + make_interval(mins => p_lock_minutes) else p.kyc_locked_until end
  where p.id = p_uid
  returning p.kyc_attempts, p.kyc_locked_until;
$$;

revoke all on function public.register_pin_failure(uuid,int,int) from public, anon, authenticated;
revoke all on function public.register_kyc_failure(uuid,int,int) from public, anon, authenticated;
grant execute on function public.register_pin_failure(uuid,int,int) to service_role;
grant execute on function public.register_kyc_failure(uuid,int,int) to service_role;
