# How Breet, Anchor and Dojah actually work (read from their docs, Dec 2026)

## Breet (crypto rails)
- Auth: headers `x-app-id`, `x-app-secret`, `X-Breet-Env: sandbox|production`. API access is for onboarded (VIP) partners.
- **Deposit** (user sells crypto): `POST /trades/sell/assets/{assetId}/generate-address` once per user per asset (permanent address, `label` = our user id; duplicate label => 400). Lifecycle: `trade.pending` -> `trade.completed` | `trade.flagged` | `trade.deleted`. Credit ONLY on `trade.completed`; fetch `GET /trades/transactions/{id}` for authoritative amounts. `amountInUSD` is recalculated each event.
- Flagged = under compliance review or below the asset minimum; below-minimum clears when the same address tops up, or via resolution fee (API `POST /trades/sells/sell/{id}/complete`, or auto-resolution). Wrong asset sent => Breet auto-creates a new address (event `trade.address.created`, same label) and processes it: we MUST record that address (done).
- Proceeds land in the wallet in your *holding currency* (USD/NGN/GHS; dashboard: Settings > Crypto Settings). Our sell flow needs **NGN**. Auto-settlement (bank payout per address, optional `markupPercent` 0-10%) only pays NGN/GHS; we do not use it under Option A.
- **Withdrawal / buy**: `POST /payments/withdraw/address` debits the **USD** balance (stablecoins on ERC20/TRC20/BSC/SOL/TON/BASE, plus BTC/LTC/DOGE/BCH). Needs Breet PIN; optional IP allowlist (up to 15 IPs). Same USD amount to same address within 1 minute = rejected. States: pending (debited) -> processing -> completed | reversed | rejected (both refund). Min/max are per integration. Fee bearer default `user` (recipient gets amount - fee).
- **NGN -> USD**: `POST /payments/fiat-to-usd {amount}` returns an EMPTY body: no rate, no USD amount. Observe the effective rate by diffing `GET /users/fetch-integration` balances (`fiatWallets[].balance`, major units). Breet's NGN bank payout (`POST /payments/withdraw/bank/{id}`) has per-integration min/max/daily limits.
- Webhooks: IP allowlist + `x-webhook-secret` (static, not a signature); ordering not guaranteed; retries up to 7x on non-2xx; 7-day retention; resend endpoint exists. Always re-fetch the object by id.
- Rate limits: 500/min default, withdraw 200/min, 429 body is non-standard (`Retry-After` header).
- Sandbox: `POST /trades/sell/mock-trade`; withdrawal outcomes keyed by amount (USD <=15 reversed, =50 processing).

## Anchor (naira collection + payout)
- Auth: `x-anchor-key`. Amounts always kobo. Go-live: sandbox integration -> SLA + questionnaire -> pre-go-live call -> KYB -> live; a root **Master Account** is auto-created (our treasury).
- **Collections (Option A)**: Reserved Accounts, `POST /pay/reserved-account` (single request: provider `ninepsb`/Providus + name + email + BVN). Payments settle into the payout/settlement account set on the dashboard. Event `payin.received` -> `relationships.payIn.data.id`; confirm with `GET /pay/payin/{id}` (status COMPLETED, amount, `reservedAccount` id, `sessionId`). Needs Anchor's payment program enabled; default cap 1000 reserved accounts.
- `nip.inbound.completed` only identifies the *deposit account* (useless for per-user attribution under Option A).
- **Payouts**: list banks (`attributes.nipCode`), verify account, create counterparty (`verifyName: true`; re-create returns existing), `POST /api/v1/transfers` type `NIPTransfer` (`reference`: unique, **lowercase alphanumeric**, <100 chars, dedupes). Status via events `nip.transfer.initiated|successful|failed|reversed` and `GET /api/v1/transfers/verify/{transferId}` (takes the transfer id; re-queries the provider).
- Balance: `GET /api/v1/accounts/{id}` -> `attributes.availableBalance` (kobo).
- Webhooks: `x-anchor-signature` = Base64(hex(HMAC-SHA1(rawBody, webhookToken))); token max 10 chars; `deliveryMode` AtLeastOnce = 5 retries on non-200; `supportIncluded` embeds resources. Create in dashboard (sandbox keys cannot create via API).

## Dojah (KYC)
- `POST /api/v1/kyc/bvn/verify`, headers `Authorization: <secret key>` (no Bearer) and `AppId`; body `bvn`, `selfie_image` (base64, no data: prefix), optional `threshold` 50-100 (default 90). Response `entity`: `first_name, middle_name, last_name, date_of_birth ("15-Apr-1985"), phone_number1, gender ("Male"), image, selfie_verification{confidence_value, match}`.
- Errors: 402 = Dojah wallet out of balance (fund it), 429 back off. Prepaid wallet billing.
