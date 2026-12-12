-- 0003_webhook_retry.sql: retry bookkeeping for the webhook processor.
alter table public.webhook_events
  add column if not exists attempts int not null default 0,
  add column if not exists last_error text;
