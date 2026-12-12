# Security: what was built, how it is proven, and what only you can switch on

Run everything with `npm run security` (types, 100+ unit checks, secret scan of the repo and of the built bundle, dependency audit).
Database checks: `createdb crypto_test && DB=crypto_test sh supabase/tests/run.sh`.

| # | Requirement | What exists | Proof |
|---|---|---|---|
| 1 | Hash every password | Passwords go browser -> server (inside the encrypted envelope) -> Supabase Auth, which stores a **bcrypt** hash. The app never stores, logs or returns one. Transaction PINs: HMAC + scrypt, per-user salt, 5 tries then locked. Session ids and admin TOTP secrets are stored hashed / encrypted. | No password column exists; `selftest` section 14 |
| 2 | API keys on the server, never the browser | The browser has no Supabase client, URL or key. Provider keys exist only as server env vars. The only two values shipped are public (a signature-verification key and an encryption key). | `npm run security:bundle` fails the build if any secret or server-only name appears in `dist/` (0 hits) |
| 3 | Lock the database so users only see their own data | RLS on every table, **zero** table grants for `anon`/`authenticated`, no function callable by them, all `SECURITY DEFINER` functions pin `search_path`. Customers never query the DB; the server does, after checking the session. | `security.test.sql` re-audits all of this on every migration |
| 4 | Force HTTPS everywhere | Vercel redirects http->https; the API additionally **refuses** any non-HTTPS request; HSTS (2 years, preload); CSP `upgrade-insecure-requests`; cookies are `Secure`. | selftest 13 |
| 5 | Check every form on the server | Every route re-validates type, length, format and ownership (`server/validate.ts`, `security.ts`, per-route checks). The page's checks are cosmetic. | selftest 11-15 |
| 6 | Block SSL stripping / downgrade | HSTS with `includeSubDomains; preload`, `__Host-` cookies (HTTPS-only, no Domain), server refuses HTTP. **You must submit the domain at hstspreload.org** once live. | headers in `vercel.json` |
| 7 | Parameterised queries (no SQL injection) | All access is through Supabase's query builder and RPC functions with bound parameters. No string-built SQL, no `.or()`/raw filters; a test **fails the build** if one is introduced. Search wildcards are escaped. | selftest 15 (source gate) |
| 8 | Rate limit login | Login: 30/10 min per IP and 5/15 min per email (hashed). Admin login: 10/15 min per IP, 5/15 min per email. Also signup, reset, handshake, quotes, password change, PIN and KYC lockouts. Atomic DB counter; **fails closed** if the limiter is down. Put Vercel Firewall rate limits in front as an outer layer. | `security.test.sql`; selftest 13 |
| 9 | CSRF protection | Four layers: same-origin `Origin`/`Sec-Fetch-Site` check, `SameSite=Strict` cookies, JSON-only (blocks form posts), and every call needs the encrypted envelope bound to a session key a foreign site cannot obtain. | selftest 13 |
| 10 | Secure session cookie | `HttpOnly; Secure; SameSite=Strict; Path=/`, `__Host-` prefix, random 256-bit id (only its hash is stored). Customers: 30 min idle / 7 days max. Admins: 15 min idle / 8 h max. All sessions are revoked on password reset/change and account freeze. | selftest 1, 13 |
| 11 | Reset links and OTPs expire | Reset/confirm links are single-use (`verifyOtp`) and a reset signs the user out everywhere. Admin authenticator codes last 30 s and **cannot be reused**. **You must set Supabase "Email OTP expiration" to 900 seconds** (see below). | selftest 14 |
| 12 | Limit file uploads | The only upload is the verification selfie: must be a complete JPEG (magic bytes + end marker), <= ~2 MB, base64-clean. PNG, SVG, scripts and truncated files are refused. There are no storage buckets. | selftest 14 |
| 13 | Lock the admin pages | Separate function and page, own cookie and session kind, password **plus** authenticator code, `admin`/`viewer` roles, optional IP allowlist (`ADMIN_IPS`), 15 min idle, `noindex`. Admins are created only by `npm run admin:create` (no enrolment endpoint). Admin accounts cannot sign in to the customer app. Every action is written to an **append-only audit log** (the database refuses edits and deletes) before it runs. Admin code is not in the customer bundle. | `security.test.sql`; build output |
| 14 | Recheck every price on the server | The browser sends only an asset and a USD amount. The server prices it (reference rate + spread), stores the quote, and the debit uses the **stored** quote. Sells are credited from Breet's own record, deposits from Anchor's, never from a request body. | selftest 15; `buy.test.sql` |
| 15 | Update risky packages, delete unused | `npm audit`: 0 known vulnerabilities. Removed `jose`, `@hono/node-server` and the `pgcrypto` extension (unused). `depcheck` is clean. Dependabot is configured (`.github/dependabot.yml`). | `npm run security:deps` |
| 16 | Scan history for used keys, replace them | `npm run security:history` scans **every commit on every branch**, and `--env file` also flags exact values that have no recognisable shape. `npm run keys:rotate` re-encrypts stored data under a new key. | Tested on a repo where keys were committed then deleted: found |

## Do these once (they cannot be done from code)
**Supabase dashboard**
1. Authentication -> Email -> **OTP expiration = 900** (15 min).
2. Authentication -> Email Templates. Confirm signup: link to `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email`. Reset password: link to `{{ .SiteURL }}/auth/reset?token_hash={{ .TokenHash }}&type=recovery`. Set Site URL to your app URL.
3. Turn **on** "Confirm email". Raise the minimum password length to 10.
4. Project Settings -> API: remove `public` from **Exposed schemas** (the app never uses the Data API; this closes it entirely as a second lock).
5. Authentication -> Rate Limits: keep the defaults or lower them (our limiter is the first line).

**Vercel**: store provider keys as *Sensitive* environment variables, Production only; enable Deployment Protection on previews; add a Firewall rate-limit rule on `/api/auth/*` and `/api/admin/*`; set `APP_URL`, `APP_ORIGINS`, optionally `ADMIN_IPS`.
**Breet / Anchor**: turn on their IP allowlists for withdrawals and payouts (needs a static egress IP).
**Domain**: submit to hstspreload.org.

## If a key was ever exposed: rotate, then purge
Run `npm run security:history` in YOUR repository (I cannot see it). Treat every hit as leaked.
| Key | How to replace | Effect |
|---|---|---|
| Supabase service role / JWT secret / anon | Project Settings -> API -> roll the secret, update Vercel | Briefly breaks the API until redeployed |
| Breet app secret, withdrawal PIN, webhook secret | Breet dashboard -> regenerate; update Vercel and the webhook | Change the PIN FIRST |
| Anchor API key, webhook token | Anchor dashboard -> rotate; update the webhook URL `?k=` and token | |
| Dojah secret | Dojah dashboard -> regenerate | |
| `TICKET_KEY`, `SEAL_*`, `SIGN_*` | `npm run genkeys`, update Vercel, redeploy | Everyone re-handshakes; nothing is lost |
| `DATA_KEY` | `OLD_DATA_KEY=.. NEW_DATA_KEY=.. npm run keys:rotate -- --dry-run`, then for real, then set `DATA_KEY` | Re-encrypts BVN/KYC/admin secrets; safe to re-run |
| `HASH_KEY` | add `--rotate-hash` and `NEW_HASH_KEY` | Recomputes BVN hashes and **clears all PINs** (users set a new one) |
| An admin's authenticator | `npm run admin:create -- email admin --reset-totp` | Their sessions are revoked |
After rotating, remove the old values from git history (`git filter-repo` or BFG) and force-push. Rotation is what protects you; purging history is hygiene, because clones and forks keep old data.

## Known limits (honest list)
- Login, reset and the provider calls are written and unit-tested, but have **not been run against a live Supabase project**; run through sign up, confirm, login, reset, password change and an admin login on staging first.
- The rate limiter is a fixed window (a burst at a window edge can briefly double). Vercel Firewall rules add a second layer.
- A compromised customer device can still use that customer's session. Withdrawals need the PIN, a 24 h cooling-off on new destinations and a PIN-change lock for that reason.
- Admin settlement is single-person. Consider requiring a second admin for large amounts.
