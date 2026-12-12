# Web app (React + Vite)

- **Run with fake data (no backend):** `npm install && npm run dev:demo`  (works on Windows, Mac and Linux; open on a phone-sized window)
- **Run for real:** copy `.env.example` to `.env`, fill the two `VITE_*` values printed by `npm run genkeys` and the server variables, then `npm run dev`. The browser never receives a Supabase URL or key.
- **Deploy:** push to Vercel. `vercel.json` builds the app (`npm run build`) and serves `api/` as functions.
- Supabase Auth is used only by the SERVER as a password vault and email sender. The browser holds an HttpOnly session cookie and nothing else; all data goes through the encrypted `/api` envelope, and direct table access is disabled (migration 0004, audited by `supabase/tests/security.test.sql`).
- The admin dashboard is a separate page at `/admin` (own bundle, own cookie, authenticator-code login). Create admins with `npm run admin:create -- you@company.com`.
- Design tokens live at the top of `src/styles.css`. Icons are Phosphor (bold for actions, duotone for lists).
- `?screen=auth|kyc|pin` and `?nobank` previews exist only in demo builds.

## Layout
- **Phone** (< 768 px): single column with a floating bar (Home, Assets, History + Account), each icon titled.
- **iPad portrait** (768-1023 px): wider content, larger action tiles, assets in two columns, dialogs centred.
- **Laptop / iPad landscape** (>= 1024 px): left sidebar, two-column home, and a **list + details split view** on Transaction history and Assets.
- **Assets** are fetched live from Breet (`GET /trades/assets`), so everything Breet supports is listed. Narrow it with `SELL_ASSET_ALLOWLIST`. Asset icons load only from `assets.breet.io` (allowed in the CSP) and fall back to a coloured badge.
