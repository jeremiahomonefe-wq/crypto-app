// Sell flow: user sends crypto to their Breet address -> Breet credits OUR naira balance ->
// we credit the user in our ledger. Webhooks are untrusted triggers; Breet's API is the truth.
import { createHash, timingSafeEqual } from 'node:crypto';
import { db } from './db.js';
import * as breet from './providers/breet.js';
import { settleBuyFromBreet } from './buy.js';

export const BREET_IPS = (process.env.BREET_WEBHOOK_IPS ??
  '46.101.201.155,46.101.225.109,46.101.225.97,46.101.225.251,159.89.20.62').split(',').map((s) => s.trim());

export const safeEqual = (a: string, b: string) => {
  const ha = createHash('sha256').update(a).digest(), hb = createHash('sha256').update(b).digest();
  return timingSafeEqual(ha, hb);
};

// Layer 1+2 from Breet's recommended flow (IP allowlist + shared secret header).
// Layer 3 (fetching the trade from Breet) happens in processBreetEvent.
export function verifyBreetRequest(h: { get(n: string): string | null | undefined }): boolean {
  const secret = process.env.BREET_WEBHOOK_SECRET;
  if (!secret) return false;
  const ip = (h.get('x-real-ip') ?? h.get('x-forwarded-for')?.split(',')[0] ?? '').trim();
  return BREET_IPS.includes(ip) && safeEqual(h.get('x-webhook-secret') ?? '', secret);
}

export function sellEntries(a: { amountNgn: number; feeBps: number; userAcc: string; breetAcc: string; feeAcc: string }) {
  const gross = Math.round(a.amountNgn * 100);                 // kobo
  const fee = Math.floor((gross * a.feeBps) / 10_000);
  const entries = [
    { account_id: a.userAcc, amount: gross - fee },
    ...(fee > 0 ? [{ account_id: a.feeAcc, amount: fee }] : []),
    { account_id: a.breetAcc, amount: -gross },                // contra: naira now held at Breet
  ];
  return { gross, fee, entries };
}

let sysAccounts: Record<string, string> | undefined;
export async function systemAccounts() {
  if (sysAccounts) return sysAccounts;
  const { data, error } = await db().from('accounts').select('id,kind').is('user_id', null);
  if (error || !data) throw new Error('system_accounts_unavailable');
  return (sysAccounts = Object.fromEntries(data.map((r) => [r.kind, r.id])));
}

export async function processBreetEvent(rowId: number): Promise<void> {
  const sb = db();
  const { data: row } = await sb.from('webhook_events').select('id,payload,status,attempts').eq('id', rowId).single();
  if (!row || row.status === 'processed') return;
  try {
    const p = row.payload as { event: string; id: string };
    if (p.event === 'trade.completed') await creditSell(p.id, row.payload);
    else if (p.event.startsWith('withdrawal.')) await settleBuyFromBreet(p.id);
    else if (p.event === 'trade.address.created') await recordRecoveryAddress(row.payload as any);
    // pending / flagged / deleted / address.created / withdrawal.*: recorded only, no money moves here.
    await sb.from('webhook_events').update({ status: 'processed', processed_at: new Date().toISOString(), last_error: null }).eq('id', rowId);
  } catch (e) {
    await sb.from('webhook_events').update({
      status: 'failed', attempts: row.attempts + 1, last_error: String((e as Error).message).slice(0, 200),
    }).eq('id', rowId);
  }
}

// Wrong-asset recovery: Breet opens a NEW address (same label we set = user id) and fires this event.
// Without recording it, the recovered deposit would arrive on an address we cannot map to a user.
async function recordRecoveryAddress(p: { id: string; address: string; asset: string; label?: string }) {
  const uid = p.label ?? '';
  if (!/^[0-9a-f-]{36}$/i.test(uid) || !p.address) throw new Error('bad_address_event');
  const { data: user } = await db().from('profiles').select('id').eq('id', uid).maybeSingle();
  if (!user) throw new Error('unknown_label');
  const { error } = await db().from('deposit_addresses').insert({
    user_id: uid, asset: p.asset, network: 'recovery', address: p.address, breet_ref: p.id });
  if (error && error.code !== '23505') throw new Error('store_failed');
}

async function creditSell(tradeId: string, payload?: any) {
  const sb = db();
  const tx = await breet.getTransaction(tradeId);                // authoritative amounts, not the webhook body
  if (tx.status !== 'completed' || tx.walletCredited !== true) throw new Error('trade_not_completed');
  if ((tx.currency ?? '').toLowerCase() !== 'ngn') throw new Error('unsupported_currency');

  const { data: addr } = await sb.from('deposit_addresses').select('user_id,asset').eq('address', tx.address).maybeSingle();
  if (!addr) throw new Error('unknown_address');                 // needs manual review, never guess a user

  const { data: acct } = await sb.from('accounts').select('id').eq('user_id', addr.user_id).eq('kind', 'user_ngn').single();
  if (!acct) throw new Error('user_account_missing');
  const sys = await systemAccounts();

  const { gross, fee, entries } = sellEntries({
    amountNgn: tx.amount, feeBps: Number(process.env.SELL_FEE_BPS ?? 0),
    userAcc: acct.id, breetAcc: sys.ext_breet, feeAcc: sys.revenue_fees,
  });
  const { error } = await sb.rpc('post_transaction', {
    p_idem: `breet:trade:${tradeId}`,                            // same trade can never credit twice
    p_type: 'sell', p_user: addr.user_id, p_provider: 'breet', p_ref: tradeId,
    p_meta: {
      identifier: addr.asset,                                        // Breet asset identifier we issued the address for
      cryptoAmount: Number.isFinite(Number(payload?.cryptoAmount)) && Number(payload?.cryptoAmount) > 0 ? Number(payload.cryptoAmount) : undefined,
      usd: tx.amountReceived, rate: tx.rate, txHash: tx.txHash, grossKobo: gross, feeKobo: fee, creditedKobo: gross - fee,
    },
    p_entries: entries,
  });
  if (error) throw new Error('ledger_post_failed');
}
