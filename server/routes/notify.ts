import { Hono } from 'hono';
import { db } from '../db.js';
import { requireAuth } from '../auth.js';
import type { AppEnv } from '../session.js';
import { formatNotification } from '../notify.js';

export const notify = new Hono<AppEnv>();
notify.use('*', requireAuth);

notify.post('/summary', async (c) => {
  const { count } = await db().from('notifications').select('id', { count: 'exact', head: true }).eq('user_id', c.get('uid')).is('read_at', null);
  return c.json({ unread: count ?? 0 });
});
notify.post('/list', async (c) => {
  const before = Number(c.get('in')?.before) || undefined;
  let q = db().from('notifications').select('id,kind,data,created_at,read_at').eq('user_id', c.get('uid')).order('id', { ascending: false }).limit(30);
  if (before) q = q.lt('id', before);
  const { data } = await q;
  return c.json({ items: (data ?? []).map(formatNotification), more: (data?.length ?? 0) === 30 });
});
// Input: { id } or { all: true }
notify.post('/read', async (c) => {
  const i = c.get('in') ?? {}; const now = new Date().toISOString();
  let q = db().from('notifications').update({ read_at: now }).eq('user_id', c.get('uid')).is('read_at', null);
  if (i.all !== true) { const id = Number(i.id); if (!Number.isSafeInteger(id) || id <= 0) return c.json({ error: 'bad_input' }, 400); q = q.eq('id', id); }
  await q;
  return c.json({ ok: true });
});
