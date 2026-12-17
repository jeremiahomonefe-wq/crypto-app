import { Hono } from 'hono';
import { db } from '../db.js';
import { requireAuth } from '../auth.js';
import { unsealField, type AppEnv } from '../session.js';
import { pinGate, COOLING_MS } from '../pingate.js';
import * as anchor from '../providers/paystack.js';
import { namesMatch, startTransfer } from '../withdraw.js';
import { isAccountNumber, isBankCode, isIdemKey, isKobo, isUuid, maskLast4 } from '../validate.js';
import { levelFor, pointsOf } from '../levels.js';

export const withdraw = new Hono<AppEnv>();
withdraw.use('*', requireAuth);

let banks: { at: number; list: { code: string; name: string }[] } | undefined;
withdraw.post('/banks', async (c) => {
  if (!banks || Date.now() - banks.at > 6 * 3_600_000) {
    try { banks = { at: Date.now(), list: await anchor.listBanks() }; } catch { return c.json({ error: 'provider_unavailable' }, 502); }
  }
  return c.json({ banks: banks.list });
});

withdraw.post('/destinations', async (c) => {
  const { data } = await db().from('bank_accounts').select('id,bank_name,account_number,account_name,active_after')
    .eq('user_id', c.get('uid')).is('deleted_at', null).order('created_at');
  return c.json({ destinations: (data ?? []).map((d) => ({
    id: d.id, bankName: d.bank_name, accountLast4: maskLast4(d.account_number), accountName: d.account_name, usableAt: d.active_after,
  })) });
});

// Input: { bankCode, accountNumber: Sealed("account"), pin: Sealed("pin") }
withdraw.post('/destinations/add', async (c) => {
  const uid = c.get('uid');
  const input = c.get('in');
  const bankCode = String(input.bankCode ?? '');
  let accountNumber: string;
  try { accountNumber = await unsealField(input.accountNumber, 'account'); } catch { return c.json({ error: 'bad_input' }, 400); }
  if (!isBankCode(bankCode) || !isAccountNumber(accountNumber)) return c.json({ error: 'bad_input' }, 400);

  const denied = await pinGate(c, input.pin);
  if (denied) return denied;

  const sb = db();
  const { data: p } = await sb.from('profiles').select('kyc_status,full_name').eq('id', uid).single();
  if (p?.kyc_status !== 'verified' || !p.full_name) return c.json({ error: 'kyc_required' }, 403);

  const { data: dup } = await sb.from('bank_accounts').select('id').eq('user_id', uid)
    .eq('bank_code', bankCode).eq('account_number', accountNumber).is('deleted_at', null).maybeSingle();
  if (dup) return c.json({ id: dup.id });
  const { count } = await sb.from('bank_accounts').select('id', { count: 'exact', head: true }).eq('user_id', uid).is('deleted_at', null);
  if ((count ?? 0) >= 5) return c.json({ error: 'too_many_destinations' }, 422);

  let acct: { accountName: string; bankName: string };
  try { acct = await anchor.verifyAccount(bankCode, accountNumber); } catch { return c.json({ error: 'account_not_found' }, 422); }
  if (!namesMatch(p.full_name, acct.accountName)) return c.json({ error: 'name_mismatch' }, 422);   // own accounts only

  let cp: string;
  try { cp = await anchor.createCounterparty({ accountName: acct.accountName, accountNumber, bankCode }); }
  catch { return c.json({ error: 'provider_unavailable' }, 502); }

  const { data: row, error } = await sb.from('bank_accounts').insert({
    user_id: uid, bank_code: bankCode, bank_name: acct.bankName, account_number: accountNumber, account_name: acct.accountName,
    anchor_counterparty_id: cp, active_after: new Date(Date.now() + COOLING_MS).toISOString(),
  }).select('id,active_after').single();
  if (error) return c.json({ error: 'server_error' }, 500);
  return c.json({ id: row.id, usableAt: row.active_after });
});

// Input: { destinationId, amountKobo, key, pin: Sealed("pin") }. `key` = client-generated idempotency key.
withdraw.post('/request', async (c) => {
  const uid = c.get('uid');
  const input = c.get('in');
  if (!isKobo(input.amountKobo) || !isIdemKey(input.key) || typeof input.destinationId !== 'string') {
    return c.json({ error: 'bad_input' }, 400);
  }
  const denied = await pinGate(c, input.pin);
  if (denied) return denied;

  const sb = db();
  const { data: p } = await sb.from('profiles').select('kyc_status').eq('id', uid).single();
  if (p?.kyc_status !== 'verified') return c.json({ error: 'kyc_required' }, 403);

  const { data: id, error } = await sb.rpc('request_withdrawal', {
    p_user: uid, p_bank: input.destinationId, p_amount: input.amountKobo,
    p_fee: Number(process.env.WITHDRAW_FEE_KOBO ?? 0), p_idem: input.key,
    p_daily_limit: levelFor(pointsOf(Number((await sb.rpc('user_volume', { p_user: uid })).data ?? 0))).current.withdrawDailyKobo,   // grows with your level
    p_min: Number(process.env.WITHDRAW_MIN_KOBO ?? 10_000),
  });
  if (error) {
    const m = error.message;
    const known = ['insufficient funds', 'daily_limit', 'destination_cooling_off', 'below_minimum', 'bad_destination'].find((k) => m.includes(k));
    return c.json({ error: known ? known.replace(' ', '_') : 'server_error' }, known ? 422 : 500);
  }
  const status = await startTransfer(id as string);   // 'pending' here means outcome unknown: the sweep resolves it
  return c.json({ id, status });
});

// Status of one withdrawal (polled by the app).
withdraw.post('/status', async (c) => {
  const { data } = await db().from('withdrawals').select('id,amount,fee,status,created_at,settled_at')
    .eq('id', String(c.get('in')?.id ?? '')).eq('user_id', c.get('uid')).maybeSingle();
  return data ? c.json(data) : c.json({ error: 'not_found' }, 404);
});

// Input: { id, pin }. Soft delete: pending transfers to it still finish; it can no longer be chosen.
withdraw.post('/destinations/remove', async (c) => {
  const input = c.get('in') ?? {};
  if (!isUuid(input.id)) return c.json({ error: 'bad_input' }, 400);
  const denied = await pinGate(c, input.pin);
  if (denied) return denied;
  const { data } = await db().from('bank_accounts').update({ deleted_at: new Date().toISOString() }).eq('id', input.id).eq('user_id', c.get('uid')).is('deleted_at', null).select('id');
  return data?.length ? c.json({ ok: true }) : c.json({ error: 'not_found' }, 404);
});
