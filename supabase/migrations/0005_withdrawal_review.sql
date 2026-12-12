-- 0005_withdrawal_review.sql: withdrawals whose outcome needs a human (never auto-reversed on a guess).
alter table public.withdrawals
  add column if not exists needs_review boolean not null default false,
  add column if not exists review_note text;
create index if not exists withdrawals_review_idx on public.withdrawals(created_at) where needs_review;
