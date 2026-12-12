// Buy flow (Option A): user's naira is debited in our ledger, crypto is sent from Breet's USD float.
import { db } from './db.js';
import { alert } from './ops.js';
import * as breet from './providers/breet.js';

// ---- pricing -------------------------------------------------------------------------------
export const quoteKobo = (usdCents: number, ratePerUsd: number) => Math.ceil(usdCents * ratePerUsd);
export const withSpread = (ref: number, bps: number) => ref * (1 + bps / 10_000);

// Reference NGN/USD rate = what our last measured conversion at Breet actually cost (written by the float job).
// BUY_REFERENCE_RATE bootstraps before the first conversion and is treated as always fresh.
export async function referenceRate(): Promise<number | null> {
  const { data } = await db().from('settings').select('value').eq('key', 'buy_rate_ref').maybeSingle();
  const v = data?.value as { rate?: number; at?: string } | undefined;
  const maxAge = Number(process.env.BUY_RATE_MAX_AGE_HOURS ?? 24) * 3_600_000;
  if (v?.rate && v.at && Date.now() - new Date(v.at).getTime() <= maxAge) return v.rate;
  const boot = Number(process.env.BUY_REFERENCE_RATE ?? 0);
  return boot > 0 ? boot : null;
}

// ---- Breet sends ---------------------------------------------------------------------------
const settle = async (id: string, outcome: 'processing' | 'completed' | 'failed', breetId?: string, txHash?: string) =>
  (await db().rpc('settle_buy', { p_id: id, p_outcome: outcome, p_breet_id: breetId ?? null, p_tx_hash: txHash ?? null })).data as string | null;

async function applyWithdrawal(orderId: string, w: breet.BreetWithdrawal): Promise<string> {
  const st = breet.mapWithdrawalStatus(w.status);
  return (await settle(orderId, st, w.id, w.txHash)) ?? st;
}

// externalId = order id: Breet lets us look a withdrawal up by it, so an unknown outcome is always resolvable.
export async function startBuy(orderId: string, retry = false): Promise<string> {
  const sb = db();
  const { data: o } = await sb.from('buy_orders').select('id,status,usd_cents,token,network,address').eq('id', orderId).single();
  if (!o) return 'not_found';
  if (o.status !== 'pending') return o.status;
  if (retry) {                                              // never re-send before checking it did not already go out
    const existing = await breet.findWithdrawal(orderId).catch(() => undefined);
    if (existing) return applyWithdrawal(orderId, existing);
  }
  try {
    const w = await breet.withdrawCrypto({
      amountUsd: Number((o.usd_cents / 100).toFixed(2)), walletAddress: o.address,
      token: o.token, network: o.network, externalId: orderId,
    });
    return (await settle(orderId, 'processing', w.id)) ?? 'processing';
  } catch (e) {
    const verdict = e instanceof breet.BreetError ? breet.classifySendError(e.status, e.message) : 'unknown';
    if (verdict === 'refund') return (await settle(orderId, 'failed')) ?? 'failed';
    if (verdict === 'float_low') {
      await sb.from('buy_orders').update({ review_note: 'float_low' }).eq('id', orderId);
      await alert('usd_float_low', { orderId });
    } else if (verdict === 'unknown' && e instanceof breet.BreetError && (e.status === 401 || e.status === 403)) {
      await alert('breet_auth_or_ip_blocked', { status: e.status });      // our configuration, not the user's problem
    }
    return 'pending';
  }
}

export async function settleBuyFromBreet(withdrawalId: string): Promise<void> {
  const w = await breet.getWithdrawal(withdrawalId);       // truth from Breet's API, not the webhook body
  const sb = db();
  let orderId: string | undefined;
  if (w.externalId && /^[0-9a-f-]{36}$/i.test(w.externalId)) {
    orderId = (await sb.from('buy_orders').select('id').eq('id', w.externalId).maybeSingle()).data?.id;
  }
  orderId ??= (await sb.from('buy_orders').select('id').eq('breet_withdrawal_id', w.id).maybeSingle()).data?.id;
  if (!orderId) return;                                    // not one of our buy orders (e.g. a manual dashboard withdrawal)
  await applyWithdrawal(orderId, w);
}

const FLOAT_LOW_REFUND_MS = Number(process.env.FLOAT_LOW_REFUND_MINUTES ?? 60) * 60_000;

// Resolve orders stuck in pending/processing. Never guesses: lookup first, then (re)send, refund only on
// facts (Breet rejected pre-debit, or float stayed empty for an hour with no send recorded).
export async function sweepBuys(): Promise<number> {
  const sb = db();
  const { data } = await sb.from('buy_orders').select('id,status,breet_withdrawal_id,created_at,review_note,needs_review')
    .in('status', ['pending', 'processing']).lt('created_at', new Date(Date.now() - 90_000).toISOString())
    .order('created_at').limit(25);
  for (const o of data ?? []) {
    try {
      const age = Date.now() - new Date(o.created_at).getTime();
      if (o.breet_withdrawal_id) { await applyWithdrawal(o.id, await breet.getWithdrawal(o.breet_withdrawal_id)); continue; }
      if (o.review_note === 'float_low' && age > FLOAT_LOW_REFUND_MS) {
        const ex = await breet.findWithdrawal(o.id);
        if (ex) await applyWithdrawal(o.id, ex); else await settle(o.id, 'failed');
        continue;
      }
      const st = await startBuy(o.id, true);
      if (st === 'pending' && age > 6 * 3_600_000 && !o.needs_review) {
        await sb.from('buy_orders').update({ needs_review: true, review_note: 'unsent_after_6h' }).eq('id', o.id);
      }
    } catch { /* next sweep */ }
  }
  return data?.length ?? 0;
}
