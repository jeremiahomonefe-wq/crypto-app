import { createMiddleware } from 'hono/factory';
import type { Context } from 'hono';
import { createHash } from 'node:crypto';

export const clientIp = (c: Context) =>
  (c.req.header('x-real-ip') ?? c.req.header('x-forwarded-for')?.split(',')[0] ?? '').trim() || 'unknown';
const isLocal = (host: string) => host === 'localhost' || host === '127.0.0.1' || host === '[::1]';

// 1. HTTPS only. Vercel already redirects http -> https at the edge; this refuses anything that slipped through
//    (e.g. a misconfigured proxy), so credentials and cookies are never accepted over plain HTTP.
export const httpsOnly = createMiddleware(async (c, next) => {
  const url = new URL(c.req.url);
  const proto = (c.req.header('x-forwarded-proto') ?? url.protocol.replace(':', '')).split(',')[0].trim();
  if (proto !== 'https' && !isLocal(url.hostname)) return c.json({ error: 'https_required' }, 400);
  await next();
  c.res.headers.set('Strict-Transport-Security', 'max-age=63072000; includeSubDomains; preload');
  c.res.headers.set('Cache-Control', 'no-store');
  c.res.headers.set('X-Content-Type-Options', 'nosniff');
});

// 2. CSRF. Layered: (a) Origin / Fetch-Metadata must be same-site, (b) cookies are SameSite=Strict,
//    (c) every call needs the encrypted envelope bound to an in-memory session key a foreign site cannot obtain.
export const csrf = createMiddleware(async (c, next) => {
  if (c.req.method === 'GET' || c.req.method === 'HEAD' || c.req.method === 'OPTIONS') return next();
  const allowed = (process.env.APP_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  const self = new URL(c.req.url).origin;
  const origin = c.req.header('origin');
  const site = c.req.header('sec-fetch-site');
  if (origin) {
    if (origin !== self && !allowed.includes(origin)) return c.json({ error: 'forbidden' }, 403);
  } else if (site && site !== 'same-origin' && site !== 'none') {
    return c.json({ error: 'forbidden' }, 403);
  }
  if (c.req.method === 'POST' && !(c.req.header('content-type') ?? '').toLowerCase().startsWith('application/json')) {
    return c.json({ error: 'forbidden' }, 403);                    // blocks form posts (the classic CSRF vector)
  }
  await next();
});

// 3. Optional allowlist for the admin surface: ADMIN_IPS=1.2.3.4,5.6.7.8 (unset = no IP restriction).
export const adminIpAllow = createMiddleware(async (c, next) => {
  const list = (process.env.ADMIN_IPS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  if (list.length && !list.includes(clientIp(c))) return c.json({ error: 'forbidden' }, 403);
  await next();
});

// ---- input rules (server-side: the page's checks are only a convenience) ----------------------
export const normEmail = (v: unknown): string | null => {
  const e = typeof v === 'string' ? v.trim().toLowerCase() : '';
  return e.length <= 254 && /^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/.test(e) ? e : null;
};
const COMMON = new Set(['password', 'password1', 'password123', '1234567890', '12345678910', 'qwertyuiop', 'qwerty123456', 'iloveyou123', 'letmein1234',
  'welcome1234', 'admin12345', 'abc1234567', '0123456789', 'passw0rd123', 'monkey12345', 'football123', 'changeme123', 'password1234', 'qazwsxedc123']);
export function passwordProblem(pw: unknown, email?: string): string | null {
  if (typeof pw !== 'string') return 'weak_password';
  if (pw.length < 10 || pw.length > 128) return 'weak_password';
  const l = pw.toLowerCase();
  if (COMMON.has(l) || /^(.)\1+$/.test(pw) || /^\d+$/.test(pw)) return 'weak_password';
  const local = email?.split('@')[0] ?? '';
  if (local.length >= 4 && l.includes(local)) return 'weak_password';
  return null;
}
// Have I Been Pwned range API (k-anonymity: only the first 5 hash characters leave the server). Fails open.
export async function isPwned(pw: string): Promise<boolean> {
  if (process.env.PWNED_CHECK === 'off') return false;
  try {
    const sha = createHash('sha1').update(pw).digest('hex').toUpperCase();
    const r = await fetch(`https://api.pwnedpasswords.com/range/${sha.slice(0, 5)}`, { headers: { 'Add-Padding': 'true' }, signal: AbortSignal.timeout(3000) });
    if (!r.ok) return false;
    return (await r.text()).split('\n').some((l) => { const [h, n] = l.trim().split(':'); return h === sha.slice(5) && Number(n) > 0; });
  } catch { return false; }
}

// ---- file upload policy: the ONLY upload is the verification selfie ---------------------------
export function validateSelfieJpeg(b64: string): { ok: true; bytes: number } | { ok: false } {
  if (b64.length < 1000 || b64.length > 2_800_000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) return { ok: false };   // <= ~2 MB decoded
  const buf = Buffer.from(b64, 'base64');
  const jpeg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;                   // magic bytes, not the filename or MIME the client claims
  const endsOk = buf[buf.length - 2] === 0xff && buf[buf.length - 1] === 0xd9;           // complete JPEG (EOI marker)
  return jpeg && endsOk ? { ok: true, bytes: buf.length } : { ok: false };
}
