import { Hono } from 'hono';
import { db } from '../db.js';
import { requireAuth } from '../auth.js';
import { unsealField, type AppEnv } from '../session.js';
import { hashPin, pinIsAcceptable, verifyPin } from '../pin.js';
import { notifyUser } from '../notify.js';

export const pin = new Hono<AppEnv>();
pin.use('*', requireAuth);

pin.post('/status', async (c) => {
  const { data } = await db().from('user_security').select('pin_hash').eq('user_id', c.get('uid')).maybeSingle();
  return c.json({ hasPin: !!data?.pin_hash });
});

// Input: { pin: Sealed("pin"), current?: Sealed("pin-current") }
pin.post('/set', async (c) => {
  const uid = c.get('uid');
  const input = c.get('in');
  let next: string;
  try { next = await unsealField(input.pin, 'pin'); } catch { return c.json({ error: 'bad_input' }, 400); }
  if (!pinIsAcceptable(next)) return c.json({ error: 'weak_pin' }, 422);

  const sb = db();
  const { data: p } = await sb.from('profiles').select('kyc_status').eq('id', uid).single();
  if (p?.kyc_status !== 'verified') return c.json({ error: 'kyc_required' }, 403);

  const { data: s } = await sb.from('user_security').select('pin_hash').eq('user_id', uid).maybeSingle();
  if (s?.pin_hash) {                                   // changing an existing PIN needs the current one
    let cur: string;
    try { cur = await unsealField(input.current, 'pin-current'); } catch { return c.json({ error: 'bad_input' }, 400); }
    const r = await verifyPin(uid, cur);
    if (!r.ok) return c.json({ error: r.reason === 'locked' ? 'locked' : 'wrong_pin' }, r.reason === 'locked' ? 429 : 403);
  }
  await sb.from('user_security').upsert({
    user_id: uid, pin_hash: await hashPin(uid, next), pin_attempts: 0,
    pin_locked_until: null, pin_updated_at: s?.pin_hash ? new Date().toISOString() : null,   // wait applies to changes only
  });
  await notifyUser(uid, 'security', { event: s?.pin_hash ? 'pin_changed' : 'pin_set' });
  return c.json({ ok: true });
});
