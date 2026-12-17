import { Hono } from 'hono';
import { randomUUID } from 'node:crypto';
import { requireAuth } from '../auth.js';
import type { AppEnv } from '../session.js';
import { db } from '../db.js';
import { userEmail } from '../supa-auth.js';
import { allow } from '../ratelimit.js';
import { initCheckout } from '../providers/paystack.js';

export const deposit = new Hono<AppEnv>();
deposit.use('*', requireAuth);
deposit.post('/checkout', async (c) => {
  const uid = c.get('uid'), amountKobo = c.get('in')?.amountKobo;
  if (!Number.isSafeInteger(amountKobo) || amountKobo < 10_000 || amountKobo > 500_000_000) return c.json({ error: 'bad_input' }, 400);
  const { data: p } = await db().from('profiles').select('kyc_status').eq('id', uid).single();
  if (p?.kyc_status !== 'verified') return c.json({ error: 'kyc_required' }, 403);
  if (!(await allow(`checkout:${uid}`, 600, 10))) return c.json({ error: 'slow_down' }, 429);
  const d = await initCheckout({ email: (await userEmail(uid))!, amountKobo, userId: uid, reference: `dep${randomUUID().replace(/-/g, '')}`, callbackUrl: `${process.env.APP_URL}/` });
  return c.json({ url: d.authorization_url });
});
