import { createSecureClient } from '../../client/secure-client';

export const DEMO = import.meta.env.VITE_DEMO === '1';
export type Res<T = any> = { status: number; data: T };
export type Api = { call: <T = any>(path: string, data?: unknown) => Promise<Res<T>>; sealField: (v: string, ctx: string) => Promise<unknown> };

// The browser holds NO provider key, no token and no Supabase client: only two PUBLIC values (a signature
// verification key and an encryption key) and an HttpOnly session cookie it cannot read.
const env = import.meta.env;
const real: Api | null = DEMO ? null : createSecureClient({ signPub: JSON.parse(env.VITE_SIGN_PUB_JWK), sealPub: env.VITE_SEAL_PUB });
let demoApi: Api | undefined;
// Every call goes through the encrypted envelope; sensitive fields are sealed to the server key first.
export const api: Api = {
  async call(path, data) {
    if (DEMO) return (demoApi ??= (await import('./demo')).demoApi).call(path, data);
    return real!.call(path, data);
  },
  async sealField(v, ctx) { return DEMO ? v : real!.sealField(v, ctx); },
};
export const ok = (r: Res) => r.status >= 200 && r.status < 300;

const naira = new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN' });
export const fmtNgn = (kobo: number) => naira.format(kobo / 100);
export const fmtSigned = (kobo: number) => `${kobo >= 0 ? '+' : '−'}${naira.format(Math.abs(kobo) / 100)}`;
export const fmtUsd = (n: number) => `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export function timeAgo(iso: string) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return 'Just now'; if (s < 3600) return `${Math.floor(s / 60)} min ago`; if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}
export function hoursUntil(iso: string) { return Math.max(0, Math.ceil((new Date(iso).getTime() - Date.now()) / 3_600_000)); }

const ERRORS: Record<string, string> = {
  invalid_credentials: 'Email or password is incorrect.', weak_password: 'Use at least 10 characters that are not easy to guess.', pwned_password: 'That password appears in known data breaches. Choose another.',
  link_expired: 'That link has expired or was already used. Request a new one.', wrong_password: 'Your current password is incorrect.',
  bad_username: 'Use 3-20 letters, numbers or underscores. Some names are reserved.', username_taken: 'That username is taken.', too_many_alerts: 'You can have up to 10 active alerts.', ticket_closed: 'This conversation is closed. Start a new one.',
  account_frozen: 'Your account is on hold. Please contact support.', wrong_pin: 'Incorrect PIN. Try again.', locked: 'Too many attempts. Please wait and try again later.', pin_required: 'Set a transaction PIN first.',
  pin_recently_changed: 'You changed your PIN recently. For your safety, money movement unlocks 24 hours after a PIN change.',
  kyc_required: 'Please verify your identity first.', insufficient_funds: 'Your naira balance is too low. Deposit first.',
  daily_limit: 'This would go over your 24-hour limit.', below_minimum: 'That amount is below the minimum.',
  destination_cooling_off: 'New accounts and addresses unlock 24 hours after they are added, to protect you.',
  name_mismatch: 'The account name must match your verified name.', account_not_found: 'We could not find that account. Check the details.',
  too_many_destinations: 'You have reached the maximum number of saved accounts.', quote_expired: 'That price expired. Get a new one.',
  quote_used: 'That price was already used.', bad_address: 'That address is not valid for this network.', rate_unavailable: 'Prices are unavailable right now. Try again shortly.',
  provider_unavailable: 'A partner service is unavailable. Please try again shortly.', verification_failed: 'We could not verify you with those details. Check your BVN and take a clear selfie.',
  slow_down: 'Too many requests. Please wait a moment.', bad_input: 'Please check the details and try again.', unsupported_asset: 'That asset is not available.',
  bad_destination: 'Choose a valid saved destination.', destination_mismatch: 'That address is for a different asset.', already_verified: 'You are already verified.',
};
export const errText = (code?: string) => ERRORS[code ?? ''] ?? `Something went wrong${code ? ` (${code})` : ''}. Please try again.`;

export const commas = (s: string) => { const [i, d] = s.split('.'); return i.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (d !== undefined ? '.' + d : ''); };
export const fmtCrypto = (n: number) => `${Number(n.toFixed(8)).toLocaleString('en-US', { maximumFractionDigits: 8 })}`;
export function dayLabel(iso: string) {
  const d = new Date(iso), t = new Date(); const sod = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((sod(t) - sod(d)) / 86_400_000);
  return diff === 0 ? 'Today' : diff === 1 ? 'Yesterday' : d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
}

// Saves a file the server generated (statements). The bytes are decoded in memory and never touch a URL on any server.
export function saveFile(b64: string, filename: string, mime: string) {
  const bin = atob(b64), bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const url = URL.createObjectURL(new Blob([bytes], { type: mime })); const a = document.createElement('a');
  a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
export type Theme = 'light' | 'dark' | 'system';
export const getTheme = (): Theme => { try { const t = localStorage.getItem('theme'); return t === 'dark' || t === 'system' ? t : 'light'; } catch { return 'light'; } };
export const setTheme = (t: Theme) => { try { localStorage.setItem('theme', t); } catch { /* private mode */ } document.documentElement.setAttribute('data-theme', t); };
export const dateInput = (offsetDays = 0) => new Date(Date.now() + 3_600_000 + offsetDays * 86_400_000).toISOString().slice(0, 10);
