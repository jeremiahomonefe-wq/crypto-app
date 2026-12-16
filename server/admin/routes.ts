import { Hono } from 'hono';
import { db } from '../db.js';
import type { AppEnv } from '../session.js';
import { adminGuard, audit } from './guard.js';
import { isUuid } from '../validate.js';
import { revokeUserSessions } from '../sessions.js';
import * as anchor from '../providers/anchor.js';
import * as breet from '../providers/breet.js';
import { processBreetEvent } from '../breet-sell.js';
import { processAnchorEvent } from '../webhooks/anchor.js';
import { notifyUser } from '../notify.js';
import { cleanText } from '../validate.js';
import { isOwner } from './owners.js';
import { vaultPassword } from '../supa-auth.js';
import { normEmail } from '../security.js';
import { encryptAtRest, decryptAtRest } from '../atrest.js';
import { newSecret, verifyTotp } from '../totp.js';
import { allow } from '../ratelimit.js';

export const admin = new Hono<AppEnv>();
const view = adminGuard('viewer'), edit = adminGuard('admin');
const reasonOk = (r: unknown): r is string => typeof r === 'string' && r.trim().length >= 10 && r.length <= 300;
const like = (q: string) => q.replace(/[\\%_]/g, (m) => '\\' + m);          // wildcards in user input are escaped; values are always bound parameters

admin.post('/overview', view, async (c) => {
  const [o, conv, rate, opening] = await Promise.all([
    db().rpc('admin_overview'),
    db().from('float_conversions').select('ngn_kobo,usd_cents,rate,accepted,created_at').order('id', { ascending: false }).limit(5),
    db().from('settings').select('value').eq('key', 'buy_rate_ref').maybeSingle(),
    db().from('settings').select('value').eq('key', 'opening_balances').maybeSingle(),
  ]);
  return c.json({ ...(o.data ?? {}), conversions: conv.data ?? [], rate: rate.data?.value ?? null, opening: opening.data?.value ?? null });
});

admin.post('/review/list', view, async (c) => {
  const stale = new Date(Date.now() - 30 * 60_000).toISOString();
  const wCols = 'id,user_id,amount,fee,status,created_at,needs_review,review_note,anchor_transfer_id';
  const bCols = 'id,user_id,token,network,usd_cents,ngn_kobo,status,created_at,needs_review,review_note,breet_withdrawal_id';
  const merge = (a: any[] | null, b: any[] | null) => [...new Map([...(a ?? []), ...(b ?? [])].map((r) => [r.id, r])).values()].sort((x, y) => x.created_at.localeCompare(y.created_at)).slice(0, 50);
  const [w1, w2, b1, b2, hooks] = await Promise.all([
    db().from('withdrawals').select(wCols).eq('needs_review', true).limit(50),
    db().from('withdrawals').select(wCols).in('status', ['pending', 'processing']).lt('created_at', stale).limit(50),
    db().from('buy_orders').select(bCols).eq('needs_review', true).limit(50),
    db().from('buy_orders').select(bCols).in('status', ['pending', 'processing']).lt('created_at', stale).limit(50),
    db().from('webhook_events').select('id,provider,event_id,status,attempts,last_error,received_at').neq('status', 'processed').order('id', { ascending: false }).limit(50),
  ]);
  return c.json({ withdrawals: merge(w1.data, w2.data), buys: merge(b1.data, b2.data), webhooks: hooks.data ?? [] });
});

// Read-only look at what the PROVIDER says about an item.
async function providerState(kind: 'withdrawal' | 'buy', row: any): Promise<'completed' | 'failed' | 'pending' | 'none' | 'unknown'> {
  try {
    if (kind === 'withdrawal') return row.anchor_transfer_id ? (await anchor.getTransfer(row.anchor_transfer_id)).state : 'unknown';
    const w = row.breet_withdrawal_id ? await breet.getWithdrawal(row.breet_withdrawal_id) : await breet.findWithdrawal(row.id);
    if (!w) return 'none';
    const st = breet.mapWithdrawalStatus(w.status);
    return st === 'processing' ? 'pending' : st;
  } catch { return 'unknown'; }
}
const TABLE = { withdrawal: 'withdrawals', buy: 'buy_orders' } as const;

admin.post('/review/check', view, async (c) => {
  const { kind, id } = c.get('in') ?? {};
  if ((kind !== 'withdrawal' && kind !== 'buy') || !isUuid(id)) return c.json({ error: 'bad_input' }, 400);
  const { data: row } = await db().from(TABLE[kind as 'withdrawal' | 'buy']).select('*').eq('id', id).maybeSingle();
  return row ? c.json({ provider: await providerState(kind as 'withdrawal' | 'buy', row) }) : c.json({ error: 'not_found' }, 404);
});

// Input: { kind, id, outcome, reason, acknowledgeUnverified? }. The server refuses outcomes that contradict the provider.
admin.post('/review/settle', edit, async (c) => {
  const { kind, id, outcome, reason, acknowledgeUnverified } = c.get('in') ?? {};
  if ((kind !== 'withdrawal' && kind !== 'buy') || !isUuid(id) || (outcome !== 'completed' && outcome !== 'failed') || !reasonOk(reason)) return c.json({ error: 'bad_input' }, 400);
  const { data: row } = await db().from(TABLE[kind as 'withdrawal' | 'buy']).select('*').eq('id', id).maybeSingle();
  if (!row) return c.json({ error: 'not_found' }, 404);
  if (row.status === 'completed' || row.status === 'failed') return c.json({ error: 'already_final', status: row.status }, 409);

  const p = await providerState(kind as 'withdrawal' | 'buy', row);
  if (p === 'completed' && outcome === 'failed') return c.json({ error: 'provider_says_completed' }, 409);   // would refund money that was sent
  if (p === 'failed' && outcome === 'completed') return c.json({ error: 'provider_says_failed' }, 409);
  if (p === 'pending') return c.json({ error: 'provider_pending' }, 409);
  const needsAck = p === 'unknown' || (p === 'none' && outcome === 'completed');
  if (needsAck && acknowledgeUnverified !== true) return c.json({ error: 'needs_acknowledgement', provider: p }, 409);

  await audit(c, `settle.${kind}.${outcome}`, id, { reason: reason.trim(), provider: p, acknowledged: acknowledgeUnverified === true });
  const fn = kind === 'withdrawal' ? 'settle_withdrawal' : 'settle_buy';
  const args = kind === 'withdrawal' ? { p_id: id, p_outcome: outcome, p_transfer: null } : { p_id: id, p_outcome: outcome, p_breet_id: null, p_tx_hash: null };
  const { data, error } = await db().rpc(fn, args);
  return error ? c.json({ error: 'server_error' }, 500) : c.json({ status: data });
});

admin.post('/webhooks/retry', edit, async (c) => {
  const id = Number(c.get('in')?.id);
  if (!Number.isSafeInteger(id) || id <= 0) return c.json({ error: 'bad_input' }, 400);
  const { data: ev } = await db().from('webhook_events').select('id,provider,status').eq('id', id).maybeSingle();
  if (!ev || ev.status === 'processed') return c.json({ error: 'not_found' }, 404);
  await audit(c, 'webhook.retry', String(id), { provider: ev.provider });
  await db().from('webhook_events').update({ status: 'failed', attempts: 0 }).eq('id', id);
  await (ev.provider === 'breet' ? processBreetEvent(id) : processAnchorEvent(id));
  const { data: after } = await db().from('webhook_events').select('status,last_error').eq('id', id).single();
  return c.json(after);
});

admin.post('/alerts/list', view, async (c) => {
  const { data } = await db().from('ops_alerts').select('id,kind,detail,created_at,acknowledged_at').order('id', { ascending: false }).limit(100);
  return c.json({ alerts: data ?? [] });
});
admin.post('/alerts/ack', edit, async (c) => {
  const id = Number(c.get('in')?.id);
  if (!Number.isSafeInteger(id) || id <= 0) return c.json({ error: 'bad_input' }, 400);
  await audit(c, 'alert.ack', String(id));
  await db().from('ops_alerts').update({ acknowledged_at: new Date().toISOString() }).eq('id', id).is('acknowledged_at', null);
  return c.json({ ok: true });
});

// Reference NGN/USD rate used for buy quotes. A jump over 15% needs explicit confirmation (typo guard).
admin.post('/rate/set', edit, async (c) => {
  const { rate, confirm, reason } = c.get('in') ?? {};
  if (typeof rate !== 'number' || !Number.isFinite(rate) || rate < 100 || rate > 10_000 || !reasonOk(reason)) return c.json({ error: 'bad_input' }, 400);
  const cur = ((await db().from('settings').select('value').eq('key', 'buy_rate_ref').maybeSingle()).data?.value as { rate?: number } | undefined)?.rate;
  if (cur && Math.abs(rate / cur - 1) > 0.15 && confirm !== true) return c.json({ error: 'needs_confirm', current: cur }, 409);
  await audit(c, 'rate.set', null, { from: cur ?? null, to: rate, reason: reason.trim() });
  await db().from('settings').upsert({ key: 'buy_rate_ref', value: { rate, at: new Date().toISOString() }, updated_at: new Date().toISOString() });
  return c.json({ ok: true });
});
admin.post('/opening/set', edit, async (c) => {
  const { anchorKobo, breetKobo, reason } = c.get('in') ?? {};
  if (!Number.isSafeInteger(anchorKobo) || !Number.isSafeInteger(breetKobo) || !reasonOk(reason)) return c.json({ error: 'bad_input' }, 400);
  await audit(c, 'opening.set', null, { anchorKobo, breetKobo, reason: reason.trim() });
  await db().from('settings').upsert({ key: 'opening_balances', value: { anchor_kobo: anchorKobo, breet_kobo: breetKobo }, updated_at: new Date().toISOString() });
  return c.json({ ok: true });
});

admin.post('/users/search', view, async (c) => {
  const q = String(c.get('in')?.q ?? '').trim();
  if (q.length < 3 || q.length > 64) return c.json({ error: 'bad_input' }, 400);
  const cols = 'id,full_name,kyc_status,frozen,bvn_last4,created_at';
  let ids: string[] = [];
  if (isUuid(q)) ids = [q];
  else if (/^\d{10}$/.test(q)) ids = ((await db().from('virtual_accounts').select('user_id').eq('account_number', q)).data ?? []).map((r) => r.user_id);
  const { data } = ids.length ? await db().from('profiles').select(cols).in('id', ids)
    : await db().from('profiles').select(cols).ilike('full_name', `%${like(q)}%`).limit(20);
  return c.json({ users: data ?? [] });
});

admin.post('/users/get', view, async (c) => {
  const id = c.get('in')?.id;
  if (!isUuid(id)) return c.json({ error: 'bad_input' }, 400);
  const sb = db();
  const [p, a, va, w, b] = await Promise.all([
    sb.from('profiles').select('id,full_name,kyc_status,kyc_verified_at,bvn_last4,frozen,frozen_reason,frozen_at,created_at').eq('id', id).maybeSingle(),
    sb.from('accounts').select('id,balance').eq('user_id', id).eq('kind', 'user_ngn').maybeSingle(),
    sb.from('virtual_accounts').select('account_number,bank_name').eq('user_id', id).maybeSingle(),
    sb.from('withdrawals').select('id,amount,status,created_at,needs_review').eq('user_id', id).order('created_at', { ascending: false }).limit(10),
    sb.from('buy_orders').select('id,usd_cents,token,status,created_at,needs_review').eq('user_id', id).order('created_at', { ascending: false }).limit(10),
  ]);
  if (!p.data) return c.json({ error: 'not_found' }, 404);
  const { data: entries } = a.data ? await sb.from('ledger_entries').select('id,amount,balance_after,created_at,transactions(type,status)').eq('account_id', a.data.id).order('id', { ascending: false }).limit(20) : { data: [] };
  return c.json({ profile: p.data, balanceKobo: a.data?.balance ?? 0, virtualAccount: va.data, withdrawals: w.data ?? [], buys: b.data ?? [], entries: entries ?? [] });
});

// Freeze blocks all money movement and signs the customer out everywhere.
admin.post('/users/freeze', edit, async (c) => {
  const { id, frozen, reason } = c.get('in') ?? {};
  if (!isUuid(id) || typeof frozen !== 'boolean' || !reasonOk(reason)) return c.json({ error: 'bad_input' }, 400);
  await audit(c, frozen ? 'user.freeze' : 'user.unfreeze', id, { reason: reason.trim() });
  const { error } = await db().from('profiles').update({ frozen, frozen_reason: frozen ? reason.trim() : null, frozen_at: frozen ? new Date().toISOString() : null }).eq('id', id);
  if (error) return c.json({ error: 'server_error' }, 500);
  if (frozen) await revokeUserSessions(id, 'user');
  await notifyUser(id, 'security', { event: frozen ? 'frozen' : 'unfrozen' });
  return c.json({ ok: true });
});

admin.post('/audit/list', view, async (c) => {
  const { data } = await db().from('admin_audit').select('id,admin_id,action,target,detail,ip,created_at').order('id', { ascending: false }).limit(100);
  return c.json({ rows: data ?? [] });
});

// ---- support inbox (also receives the Suggestions Box and account-deletion requests) ----
admin.post('/support/list', view, async (c) => {
  const st = c.get('in')?.status;
  let q = db().from('support_tickets').select('id,user_id,category,subject,status,updated_at').order('updated_at', { ascending: false }).limit(100);
  if (['open', 'answered', 'closed'].includes(st)) q = q.eq('status', st);
  const { data: t } = await q;
  const ids = [...new Set((t ?? []).map((x) => x.user_id))];
  const { data: p } = ids.length ? await db().from('profiles').select('id,full_name').in('id', ids) : { data: [] };
  const names = new Map((p ?? []).map((x) => [x.id, x.full_name]));
  return c.json({ tickets: (t ?? []).map((x) => ({ ...x, name: names.get(x.user_id) ?? 'Unverified' })) });
});
admin.post('/support/thread', view, async (c) => {
  const id = c.get('in')?.id; if (!isUuid(id)) return c.json({ error: 'bad_input' }, 400);
  const { data: t } = await db().from('support_tickets').select('id,user_id,category,subject,status,created_at').eq('id', id).maybeSingle();
  if (!t) return c.json({ error: 'not_found' }, 404);
  const [{ data: m }, { data: p }] = await Promise.all([db().from('support_messages').select('id,author,body,created_at').eq('ticket_id', id).order('id').limit(200), db().from('profiles').select('full_name').eq('id', t.user_id).maybeSingle()]);
  return c.json({ ticket: t, messages: m ?? [], name: p?.full_name ?? 'Unverified' });
});
admin.post('/support/reply', edit, async (c) => {
  const { id, message } = c.get('in') ?? {}; const body = cleanText(message, 1, 1500);
  if (!isUuid(id) || !body) return c.json({ error: 'bad_input' }, 400);
  const { data: t } = await db().from('support_tickets').select('id,user_id,subject,status').eq('id', id).maybeSingle();
  if (!t) return c.json({ error: 'not_found' }, 404);
  await audit(c, 'support.reply', id, { length: body.length });
  await db().from('support_messages').insert({ ticket_id: id, author: 'admin', admin_id: c.get('uid'), body });
  await db().from('support_tickets').update({ status: 'answered', updated_at: new Date().toISOString() }).eq('id', id);
  await notifyUser(t.user_id, 'support', { ticketId: id, subject: t.subject });
  return c.json({ ok: true });
});
admin.post('/support/close', edit, async (c) => {
  const id = c.get('in')?.id; if (!isUuid(id)) return c.json({ error: 'bad_input' }, 400);
  await audit(c, 'support.close', id);
  await db().from('support_tickets').update({ status: 'closed', updated_at: new Date().toISOString() }).eq('id', id);
  return c.json({ ok: true });
});

// Owners only, and they must re-enter a fresh authenticator code. New emails only, so no existing account is taken over.
admin.post('/admins/add', edit, async (c) => {
  const uid = c.get('uid');
  if (!(await isOwner(uid))) return c.json({ error: 'not_owner' }, 403);
  if (!(await allow(`addadmin:${uid}`, 900, 5))) return c.json({ error: 'slow_down' }, 429);
  const { email: raw, password, role, code } = c.get('in') ?? {};
  const email = normEmail(raw);
  if (!email || typeof password !== 'string' || !password || password.length > 4096 || !['admin', 'viewer'].includes(role) || typeof code !== 'string') return c.json({ error: 'bad_input' }, 400);

  const sb = db();
  const { data: me } = await sb.from('admin_users').select('totp_secret_cipher,totp_last_step').eq('user_id', uid).single();
  const step = me ? verifyTotp(await decryptAtRest(me.totp_secret_cipher, 'totp'), code, Number(me.totp_last_step)) : null;
  if (step === null) return c.json({ error: 'bad_code' }, 403);
  const { data: won } = await sb.from('admin_users').update({ totp_last_step: step }).eq('user_id', uid).lt('totp_last_step', step).select('user_id');
  if (!won?.length) return c.json({ error: 'bad_code' }, 403);

  await audit(c, 'admin.create', email, { role });
  const made = await sb.auth.admin.createUser({ email, password: vaultPassword(password), email_confirm: true });
  if (!made.data.user) return c.json({ error: 'email_exists' }, 409);
  const secret = newSecret();
  const { error } = await sb.from('admin_users').insert({ user_id: made.data.user.id, role, totp_secret_cipher: await encryptAtRest(secret, 'totp'), totp_last_step: 0 });
  if (error) { await sb.auth.admin.deleteUser(made.data.user.id); return c.json({ error: 'server_error' }, 500); }
  return c.json({ ok: true, secret });
});
