import { Hono } from 'hono';
import { db } from '../db.js';
import type { AppEnv } from '../session.js';
import { checkPassword } from '../supa-auth.js';
import { startSession, endSession } from '../sessions.js';
import { allow, emailKey, ipKey, reset } from '../ratelimit.js';
import { normEmail } from '../security.js';
import { decryptAtRest } from '../atrest.js';
import { verifyTotp } from '../totp.js';
import { adminGuard, audit } from './guard.js';
import { isOwner } from './owners.js';

export const adminAuth = new Hono<AppEnv>();
const GENERIC = { error: 'invalid_credentials' };

// Input: { email, password, code }. Three factors of evidence, one generic failure message, strict throttling.
adminAuth.post('/login', async (c) => {
  const { email: raw, password, code } = c.get('in') ?? {};
  const email = normEmail(raw);
  if (!email || typeof password !== 'string' || password.length > 4096 || typeof code !== 'string') return c.json(GENERIC, 401);
  const ek = await emailKey('alogin', email);
  if (!(await allow(ipKey(c, 'alogin'), 900, 10)) || !(await allow(ek, 900, 5))) return c.json({ error: 'slow_down' }, 429);

  const uid = await checkPassword(email, password);
  if (!uid) return c.json(GENERIC, 401);
  const { data: a } = await db().from('admin_users').select('totp_secret_cipher,totp_last_step').eq('user_id', uid).maybeSingle();
  if (!a) return c.json(GENERIC, 401);
  const step = verifyTotp(await decryptAtRest(a.totp_secret_cipher, 'totp'), code, Number(a.totp_last_step));
  if (step === null) return c.json(GENERIC, 401);
  // A code can be used once: the update only succeeds if this step is newer than the last accepted one.
  const { data: won } = await db().from('admin_users').update({ totp_last_step: step }).eq('user_id', uid).lt('totp_last_step', step).select('user_id');
  if (!won?.length) return c.json(GENERIC, 401);

  await reset(ek);
  await startSession(c, 'admin', uid, true);
  c.set('uid', uid);
  await audit(c, 'admin.login', null);
  return c.json({ ok: true });
});
adminAuth.post('/logout', async (c) => { await endSession(c, 'admin'); return c.json({ ok: true }); });
adminAuth.post('/me', adminGuard(), async (c) => c.json({ userId: c.get('uid'), role: c.get('adminRole'), owner: await isOwner(c.get('uid')) }));
