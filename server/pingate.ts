import type { Context } from 'hono';
import { db } from './db.js';
import { unsealField, type AppEnv } from './session.js';
import { verifyPin } from './pin.js';

export const COOLING_MS = Number(process.env.COOLING_HOURS ?? 24) * 3_600_000;

// PIN gate for every money-moving action: correct PIN, not locked, and not changed in the last 24h.
export async function pinGate(c: Context<AppEnv>, sealedPin: unknown): Promise<Response | null> {
  const uid = c.get('uid');
  const { data: who } = await db().from('profiles').select('frozen').eq('id', uid).single();
  if (who?.frozen) return c.json({ error: 'account_frozen' }, 403);
  let pin: string;
  try { pin = await unsealField(sealedPin, 'pin'); } catch { return c.json({ error: 'bad_input' }, 400); }
  const r = await verifyPin(uid, pin);
  if (!r.ok) {
    if (r.reason === 'no_pin') return c.json({ error: 'pin_required' }, 403);
    if (r.reason === 'locked') return c.json({ error: 'locked', until: r.lockedUntil }, 429);
    return c.json({ error: 'wrong_pin' }, 403);
  }
  const { data } = await db().from('user_security').select('pin_updated_at').eq('user_id', uid).single();
  if (data?.pin_updated_at && Date.now() - new Date(data.pin_updated_at).getTime() < COOLING_MS) {
    return c.json({ error: 'pin_recently_changed' }, 403);
  }
  return null;
}
