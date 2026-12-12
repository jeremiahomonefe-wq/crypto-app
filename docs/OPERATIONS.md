# Operations runbook

## Alerts (`select * from ops_alerts where acknowledged_at is null order by id desc;`)
| kind | meaning | what to do |
|---|---|---|
| `usd_float_low` | Breet USD below `FLOAT_USD_MIN`, or a buy was rejected for balance | Make sure Breet has NGN, the job converts it; otherwise convert in the Breet dashboard. Queued buys retry automatically and are refunded after 60 min if still unsent. |
| `breet_ngn_low` | Breet NGN too low to refill USD | Move naira Anchor -> Breet (bank transfer to your Breet funding account), then `record-rebalance.ts anchor_to_breet <naira> <ref>`. |
| `anchor_mismatch` / `breet_ngn_mismatch` | Provider balance differs from the ledger by more than `FLOAT_TOLERANCE_KOBO` | Find the missing movement (fees, unrecorded transfer, missed webhook). Set `settings.opening_balances` = `{"anchor_kobo":..,"breet_kobo":..}` for money that predates the ledger. |
| `conversion_unconfirmed` | `fiat-to-usd` was sent but the USD balance did not change in ~12s | Check Breet; if it converted, call `record_conversion(<kobo>, '<ref>')`. |
| `rate_jump` | Measured NGN/USD moved more than 5% from the last rate | Quotes keep the old rate until you set a new one: `upsert into settings values ('buy_rate_ref', '{"rate":1650,"at":"<now>"}')`. |
| `no_reference_rate` | No fresh rate: quotes are refused | Set `BUY_REFERENCE_RATE` or the setting above. |
| `breet_auth_or_ip_blocked` | Breet returned 401/403 on a send | Check API keys, withdrawal PIN, IP allowlist. Orders stay pending; nothing is refunded on a guess. |

## Stuck money
- `select * from withdrawals where needs_review;` and `select * from buy_orders where needs_review;` are cases the code refused to guess. Use **Review queue** in the admin dashboard (it checks the provider and records your reason in the audit log). Settling by SQL is a last resort and is not audited.
- Failed webhooks: `select * from webhook_events where status <> 'processed' order by id desc;` (`last_error` says why; `over_cap_review` = credit above `CREDIT_MAX_KOBO`, approve by re-queueing: `update webhook_events set status='failed', attempts=0 where id=...` after raising the cap, or credit manually).

## Going live checklist
1. Breet: API access approved, holding currency = NGN, withdrawal PIN set, IP allowlist configured, webhook URL + `x-webhook-secret` set.
2. Anchor: Master Account live (KYB), Reserved Accounts enabled (`ninepsb`), dashboard payout/settlement account = Master Account, webhook created (`payin.received`, `nip.transfer.*`) with token <= 10 chars, `ANCHOR_SIGNATURE_MODE=enforce`.
3. Dojah: production keys, wallet funded.
4. Run `scripts/anchor-probe.ts` in the sandbox and send a mock Breet trade (`POST /trades/sell/mock-trade`) end to end.

## Admin accounts and the dashboard
- Create: `npm run admin:create -- you@company.com admin` (role `viewer` = read-only). They set their password from the emailed reset link and scan the printed authenticator secret once.
- Lost authenticator: re-run with `--reset-totp`. Remove an admin: `delete from admin_users where user_id = ...` (access ends on their next request).
- The dashboard is at `/admin`. Settlements check the provider first and refuse contradictions; every action lands in the append-only audit log.
