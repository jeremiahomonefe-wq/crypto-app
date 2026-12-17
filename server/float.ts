// Float job: keep Breet's USD float stocked, measure the real NGN/USD rate we get, and reconcile balances.
// Moving naira between Anchor and Breet is a manual bank transfer for now (ops): record it with
// record_rebalance(...) in SQL, or scripts/record-rebalance.ts. Conversions at Breet are automatic.
import { db } from './db.js';
import { env } from './config.js';
import { alert } from './ops.js';
import * as breet from './providers/breet.js';
import * as anchor from './providers/anchor.js';
import * as paystack from './providers/paystack.js';
import { referenceRate } from './buy.js';

export const rateSane = (prev: number | undefined, next: number) =>
  Number.isFinite(next) && next > 0 && (!prev || Math.abs(next / prev - 1) <= 0.05);

export function planConversion(a: { usd: number; minUsd: number; targetUsd: number; ngn: number; rate: number; openBuys: number; minutesSinceLast: number }) {
  if (a.usd >= a.minUsd) return { action: 'none' as const };
  if (a.openBuys > 0 || a.minutesSinceLast < 30) return { action: 'wait' as const };   // balance diffs are only clean when nothing else is moving USD
  const need = Math.floor((a.targetUsd - a.usd) * a.rate);
  const amount = Math.min(need, Math.floor(a.ngn));
  return amount < 5000 ? { action: 'ngn_low' as const, need } : { action: 'convert' as const, ngn: amount };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const setting = async (key: string) => ((await db().from('settings').select('value').eq('key', key).maybeSingle()).data?.value ?? null) as any;

export async function runFloat(): Promise<Record<string, unknown>> {
  const sb = db();
  if (!(await sb.rpc('try_lock', { p_key: 'float', p_seconds: 120 })).data) return { skipped: 'locked' };

  const [bal, anchorKobo] = await Promise.all([breet.getBalances(), paystack.getBalanceKobo()]);
  const out: Record<string, unknown> = { breetUsd: bal.usd, breetNgn: bal.ngn, anchorKobo };

  // 1. Reconcile provider balances against our ledger (opening balances covers money that predates the ledger).
  const { data: sys } = await sb.from('accounts').select('kind,balance').is('user_id', null);
  const ledger = Object.fromEntries((sys ?? []).map((r) => [r.kind, Number(r.balance)]));
  const opening = (await setting('opening_balances')) ?? {};
  const tol = Number(process.env.FLOAT_TOLERANCE_KOBO ?? 100_000);                      // N1,000
  const checks: [string, number, number][] = [
    ['anchor_mismatch', anchorKobo, -ledger.ext_anchor + Number(opening.anchor_kobo ?? 0)],
    ['breet_ngn_mismatch', Math.round(bal.ngn * 100), -ledger.ext_breet + Number(opening.breet_kobo ?? 0)],
  ];
  for (const [kind, actual, expected] of checks) {
    if (Math.abs(actual - expected) > tol) await alert(kind, { actualKobo: actual, ledgerKobo: expected, diffKobo: actual - expected });
  }

  // 2. USD float: alert when low; convert naira -> USD when allowed.
  const minUsd = Number(process.env.FLOAT_USD_MIN ?? 200), targetUsd = Number(process.env.FLOAT_USD_TARGET ?? 1000);
  if (bal.usd < minUsd) await alert('usd_float_low', { usd: bal.usd, minUsd });
  const ref = await referenceRate();
  const last = (await sb.from('float_conversions').select('created_at').order('id', { ascending: false }).limit(1)).data?.[0];
  const { count: openBuys } = await sb.from('buy_orders').select('id', { count: 'exact', head: true }).in('status', ['pending', 'processing']);
  if (!ref) { await alert('no_reference_rate'); return { ...out, plan: 'no_rate' }; }

  const plan = planConversion({
    usd: bal.usd, minUsd, targetUsd, ngn: bal.ngn, rate: ref, openBuys: openBuys ?? 0,
    minutesSinceLast: last ? (Date.now() - new Date(last.created_at).getTime()) / 60_000 : Infinity,
  });
  out.plan = plan.action;
  if (plan.action === 'ngn_low') await alert('breet_ngn_low', { needKobo: plan.need * 100, haveNgn: bal.ngn });
  if (plan.action !== 'convert') return out;

  // 3. Convert, then MEASURE what we got (Breet's response carries no rate or amount).
  await breet.fiatToUsd(plan.ngn);
  let after = bal;
  for (let i = 0; i < 4 && after.usd <= bal.usd; i++) { await sleep(3000); after = await breet.getBalances(); }
  const gained = after.usd - bal.usd;
  if (gained <= 0) { await alert('conversion_unconfirmed', { ngn: plan.ngn }); return { ...out, converted: 'unconfirmed' }; }

  const rate = plan.ngn / gained;
  const prev = ((await setting('buy_rate_ref')) as { rate?: number } | null)?.rate;
  const accepted = rateSane(prev, rate);
  await sb.from('float_conversions').insert({ ngn_kobo: plan.ngn * 100, usd_cents: Math.round(gained * 100), rate, accepted });
  if (accepted) await sb.from('settings').upsert({ key: 'buy_rate_ref', value: { rate, at: new Date().toISOString() }, updated_at: new Date().toISOString() });
  else await alert('rate_jump', { prev, rate });
  await sb.rpc('record_conversion', { p_ngn_kobo: plan.ngn * 100, p_ref: `${Date.now()}` });
  return { ...out, converted: { ngn: plan.ngn, usd: gained, rate, accepted } };
}
