# Feature guide (what each screen does, and what you configure)

| Screen | What it does | Config / notes |
|---|---|---|
| **Home** | Bell (notifications), calculator (converter), gift (rewards), account-setup ring, 2x3 actions (Sell, Buy, Convert, Top up, Withdraw, Statement), Invite & Earn banner, recent transactions | Invite banner shows only when `REFERRAL_BONUS_KOBO` > 0 |
| **Wallet** | Balance with Top up / Withdraw, reward points, Generate statement, Manage accounts, withdrawal history | |
| **Transaction history** | Type dropdown (All, Deposits, Withdrawals, Crypto sold, Crypto purchases, Refunds, Rewards) + Filter (status, date range); tap for full details | Filtering runs in the database (`list_entries`), validated on the server |
| **Assets** | Every crypto Breet supports, your totals, deposit address + QR | `SELL_ASSET_ALLOWLIST` to narrow |
| **Statement** | PDF (banks, visa offices) or CSV for any period up to 12 months, built from the ledger; opening + credits - debits = closing | 6 per 10 minutes per customer; dates are Nigerian time |
| **Manage accounts** | Add or remove saved bank accounts and crypto addresses (PIN required) | New entries wait 24 h (`COOLING_HOURS`) |
| **Notifications** | Deposits, sells, withdrawals, purchases, rewards, new sign-ins, PIN/password changes, support replies, price alerts | Created by the database on every final transaction state, so admin settlements and webhooks all notify |
| **Converter / Insights / Price alerts** | Indicative prices from Breet's rate calculator; 24h change from our own snapshots; alerts fire from the cron sweep | Needs the cron (every 5 min on Vercel Pro). Max 10 active alerts each |
| **Rewards** | Points (1 per N1,000 sold or bought), levels, referral code and link | `LEVELS_JSON`, `REFERRAL_*` (see `.env.example`) |
| **Levels** | Higher level = higher daily withdrawal limit | Defaults: N500k / N2M / N10M / N50M |
| **Referrals** | A friend signs up with your code; once they are KYC-verified and have traded `REFERRAL_MIN_VOLUME_KOBO`, you (and optionally they) are paid from a `promo_expense` ledger account. Paid once per friend, monthly cap, frozen or unverified accounts earn nothing | **Off until `REFERRAL_BONUS_KOBO` > 0.** One BVN = one verified account stops self-referral farming |
| **Learn** | Short guides (static text in `src/screens/Learn.tsx`) | |
| **Support / Suggestions / Delete account** | Tickets in the app; replies from the admin **Support** tab notify the customer | `SUPPORT_EMAIL`, `SUPPORT_WHATSAPP`, `SUPPORT_HOURS`, `TERMS_URL`, `PRIVACY_URL` |
| **Profile** | Username, level, Account settings, Crypto settings (your deposit addresses), Security (PIN, password, signed-in devices), Preferences (Light / Dark / System theme, hide balance), Others, Log out | Theme and hide-balance are saved on the device only |
| **Favourites** (centre button) | Referrals, Rewards, Learn, Theme, Crypto Insights, Price Alert, Crypto Converter; "Manage" hides items you do not use | |

## Not built (needs a provider or a product decision)
- **Swap** (crypto to crypto), **Cards**, **Invoice**, **Bills**: Breet/Anchor do not offer these through the APIs we use.
- **Web3 wallet toggle**: self-custody is a different product.
- **Gifts**: unclear what it should do.
- **Promo banner**: marketing content, add whenever you have a campaign.
- Email/SMS/push notifications: in-app only for now (Supabase only sends the sign-up and reset emails).
