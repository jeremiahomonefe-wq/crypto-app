// Transaction PIN: HMAC(uid|pin) -> scrypt, with atomic lockout in Postgres.
import { scrypt, randomBytes, timingSafeEqual } from 'node:crypto';
import { db } from './db.js';
import { hmacHex } from './atrest.js';

const OPTS = { N: 2 ** 15, r: 8, p: 1, maxmem: 128 * 1024 * 1024 };
const kdf = (pw: string, salt: Buffer) =>
  new Promise<Buffer>((res, rej) => scrypt(pw, salt, 32, OPTS, (e, k) => (e ? rej(e) : res(k))));

export function pinIsAcceptable(pin: string): boolean {
  if (!/^\d{6}$/.test(pin)) return false;
  if (/^(\d)\1+$/.test(pin)) return false;                        // 111111
  const d = [...pin].map(Number);
  const step = d[1] - d[0];
  if (Math.abs(step) === 1 && d.every((x, i) => i === 0 || x - d[i - 1] === step)) return false;  // 123456 / 654321
  return true;
}

export async function hashPin(uid: string, pin: string): Promise<string> {
  const salt = randomBytes(16);
  const h = await kdf(await hmacHex(`pin|${uid}|${pin}`), salt);
  return `${salt.toString('base64')}.${h.toString('base64')}`;
}

export type PinResult =
  | { ok: true }
  | { ok: false; reason: 'no_pin' | 'wrong' | 'locked'; lockedUntil?: string };

export async function verifyPin(uid: string, pin: string): Promise<PinResult> {
  const sb = db();
  const { data: s } = await sb.from('user_security')
    .select('pin_hash,pin_attempts,pin_locked_until').eq('user_id', uid).maybeSingle();
  if (!s?.pin_hash) return { ok: false, reason: 'no_pin' };
  if (s.pin_locked_until && new Date(s.pin_locked_until) > new Date()) {
    return { ok: false, reason: 'locked', lockedUntil: s.pin_locked_until };
  }
  const [saltB64, hashB64] = s.pin_hash.split('.');
  const got = await kdf(await hmacHex(`pin|${uid}|${pin}`), Buffer.from(saltB64, 'base64'));
  const want = Buffer.from(hashB64, 'base64');
  if (got.length === want.length && timingSafeEqual(got, want)) {
    if (s.pin_attempts > 0) await sb.from('user_security').update({ pin_attempts: 0 }).eq('user_id', uid);
    return { ok: true };
  }
  const { data } = await sb.rpc('register_pin_failure', { p_uid: uid });
  const locked = data?.[0]?.locked_until;
  return locked && new Date(locked) > new Date()
    ? { ok: false, reason: 'locked', lockedUntil: locked }
    : { ok: false, reason: 'wrong' };
}
