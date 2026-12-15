import type { Context } from 'hono';
import { db } from './db.js';
import { clientIp } from './security.js';
import { hmacHex } from './atrest.js';

// Atomic DB counter (see hit_rate_limit). Fails CLOSED: if the limiter is unavailable, the request is refused.
type Hit = (key: string, windowSeconds: number, max: number) => Promise<boolean>;
let backend: Hit = async (key, windowSeconds, max) => {
  const { data, error } = await db().rpc('hit_rate_limit', { p_key: key, p_window_seconds: windowSeconds, p_max: max });
  if (error) console.error('rate limiter unavailable', error.code);   // shows as "too many requests" in the app
  return !error && data === true;
};
export const __setLimiterBackend = (f: Hit) => { backend = f; };   // tests only
export const allow: Hit = (key, windowSeconds, max) => backend(key, windowSeconds, max);
export const reset = (key: string) => db().rpc('reset_rate_limit', { p_key: key });
export const ipKey = (c: Context, scope: string) => `${scope}:ip:${clientIp(c)}`;
export const emailKey = async (scope: string, email: string) => `${scope}:em:${(await hmacHex(`rl|${email}`)).slice(0, 32)}`;   // hashed: no emails in the table
