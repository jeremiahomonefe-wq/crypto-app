// Server-side sessions. The browser only ever holds an opaque random id in an HttpOnly, Secure,
// SameSite=Strict cookie. No JWT, no provider key and no token is ever visible to page JavaScript.
import { createHash, randomBytes } from 'node:crypto';
import type { Context } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { db } from './db.js';
import { clientIp } from './security.js';

export type Kind = 'user' | 'admin';
export type Sess = { userId: string; kind: Kind; mfa: boolean };
const POLICY = { user: { idle: 30 * 60, abs: 7 * 86400 }, admin: { idle: 15 * 60, abs: 8 * 3600 } };   // seconds
const sha = (s: string) => createHash('sha256').update(s).digest('hex');

const isHttps = (c: Context) => new URL(c.req.url).protocol === 'https:' || c.req.header('x-forwarded-proto') === 'https';
export const cookieName = (c: Context, kind: Kind) => `${isHttps(c) ? '__Host-' : ''}${kind === 'admin' ? 'asid' : 'sid'}`;   // __Host- = Secure + no Domain + Path=/

export const cookieOptions = (c: Context, maxAge: number) =>
  ({ httpOnly: true, secure: isHttps(c), sameSite: 'Strict' as const, path: '/', maxAge });

export async function startSession(c: Context, kind: Kind, userId: string, mfa = false): Promise<void> {
  const raw = randomBytes(32).toString('base64url');
  const p = POLICY[kind];
  const { error } = await db().from('sessions').insert({
    id_hash: sha(raw), kind, user_id: userId, mfa, expires_at: new Date(Date.now() + p.abs * 1000).toISOString(),
    idle_seconds: p.idle, ip: clientIp(c), ua: (c.req.header('user-agent') ?? '').slice(0, 200),
  });
  if (error) { console.error('session insert failed', error.code); throw new Error('session_create_failed'); }
  setCookie(c, cookieName(c, kind), raw, cookieOptions(c, p.abs));
}

export async function loadSession(c: Context, kind: Kind): Promise<Sess | null> {
  const raw = getCookie(c, cookieName(c, kind));
  if (!raw || raw.length < 40 || raw.length > 64) return null;
  const { data: s } = await db().from('sessions')
    .select('user_id,kind,mfa,last_seen_at,expires_at,idle_seconds,revoked_at').eq('id_hash', sha(raw)).maybeSingle();
  const now = Date.now();
  if (!s || s.kind !== kind || s.revoked_at) return null;
  if (new Date(s.expires_at).getTime() < now) return null;                                   // absolute lifetime
  if (new Date(s.last_seen_at).getTime() + s.idle_seconds * 1000 < now) return null;         // idle timeout
  if (now - new Date(s.last_seen_at).getTime() > 60_000) {                                   // slide the idle window (at most 1 write/min)
    await db().from('sessions').update({ last_seen_at: new Date().toISOString() }).eq('id_hash', sha(raw));
  }
  return { userId: s.user_id, kind, mfa: s.mfa };
}

export async function endSession(c: Context, kind: Kind) {
  const raw = getCookie(c, cookieName(c, kind));
  if (raw) await db().from('sessions').update({ revoked_at: new Date().toISOString() }).eq('id_hash', sha(raw));
  deleteCookie(c, cookieName(c, kind), { path: '/', secure: isHttps(c) });
}
// Used after a password reset / change / freeze: every other login dies immediately.
export async function revokeUserSessions(userId: string, kind?: Kind, exceptRaw?: string) {
  let q = db().from('sessions').update({ revoked_at: new Date().toISOString() }).eq('user_id', userId).is('revoked_at', null);
  if (kind) q = q.eq('kind', kind);
  if (exceptRaw) q = q.neq('id_hash', sha(exceptRaw));
  await q;
}
export const currentRaw = (c: Context, kind: Kind) => getCookie(c, cookieName(c, kind));

export const currentHash = (c: Context, kind: Kind) => { const raw = getCookie(c, cookieName(c, kind)); return raw ? sha(raw) : undefined; };
