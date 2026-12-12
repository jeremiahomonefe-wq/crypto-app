import { Hono } from 'hono';
import { db } from '../db.js';
import { requireAuth } from '../auth.js';
import type { AppEnv } from '../session.js';
import { allow } from '../ratelimit.js';
import { cleanText, isUuid } from '../validate.js';

export const support = new Hono<AppEnv>();
support.use('*', requireAuth);
const CATS = ['support', 'suggestion', 'account_deletion'];

// Contact options come from env so you can change them without a deploy of code.
support.post('/info', (c) => c.json({ email: process.env.SUPPORT_EMAIL ?? null, whatsapp: process.env.SUPPORT_WHATSAPP ?? null, hours: process.env.SUPPORT_HOURS ?? null, termsUrl: process.env.TERMS_URL ?? null, privacyUrl: process.env.PRIVACY_URL ?? null }));

// Input: { category, subject, message }. Doubles as the Suggestions Box (category "suggestion").
support.post('/create', async (c) => {
  const uid = c.get('uid'); const i = c.get('in') ?? {};
  const subject = cleanText(i.subject, 3, 120), message = cleanText(i.message, 1, 1500);
  if (!CATS.includes(i.category) || !subject || !message) return c.json({ error: 'bad_input' }, 400);
  if (!(await allow(`ticket:${uid}`, 3600, 5))) return c.json({ error: 'slow_down' }, 429);
  const { data: t, error } = await db().from('support_tickets').insert({ user_id: uid, category: i.category, subject }).select('id').single();
  if (error || !t) return c.json({ error: 'server_error' }, 500);
  await db().from('support_messages').insert({ ticket_id: t.id, author: 'user', body: message });
  return c.json({ id: t.id });
});
support.post('/list', async (c) => {
  const { data } = await db().from('support_tickets').select('id,category,subject,status,updated_at').eq('user_id', c.get('uid')).order('updated_at', { ascending: false }).limit(30);
  return c.json({ tickets: data ?? [] });
});
support.post('/thread', async (c) => {
  const id = c.get('in')?.id; if (!isUuid(id)) return c.json({ error: 'bad_input' }, 400);
  const { data: t } = await db().from('support_tickets').select('id,category,subject,status,created_at').eq('id', id).eq('user_id', c.get('uid')).maybeSingle();
  if (!t) return c.json({ error: 'not_found' }, 404);
  const { data: m } = await db().from('support_messages').select('id,author,body,created_at').eq('ticket_id', id).order('id').limit(200);
  return c.json({ ticket: t, messages: m ?? [] });
});
support.post('/reply', async (c) => {
  const uid = c.get('uid'); const i = c.get('in') ?? {}; const body = cleanText(i.message, 1, 1500);
  if (!isUuid(i.id) || !body) return c.json({ error: 'bad_input' }, 400);
  if (!(await allow(`reply:${uid}`, 3600, 20))) return c.json({ error: 'slow_down' }, 429);
  const { data: t } = await db().from('support_tickets').select('id,status').eq('id', i.id).eq('user_id', uid).maybeSingle();
  if (!t) return c.json({ error: 'not_found' }, 404);
  if (t.status === 'closed') return c.json({ error: 'ticket_closed' }, 409);
  await db().from('support_messages').insert({ ticket_id: t.id, author: 'user', body });
  await db().from('support_tickets').update({ status: 'open', updated_at: new Date().toISOString() }).eq('id', t.id);
  return c.json({ ok: true });
});
