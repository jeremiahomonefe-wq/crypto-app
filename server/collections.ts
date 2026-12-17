// Collections: user pays their account number -> Anchor sends `nip.inbound.completed` ->
// we FETCH the inbound transfer from Anchor -> credit the user in OUR ledger.
// Fails CLOSED: anything not positively confirmed by Anchor's API is never credited.
import { db } from './db.js';
import { systemAccounts } from './breet-sell.js';
import * as anchor from './providers/anchor.js';

export const CREDIT_EVENTS = ['nip.inbound.completed'];

export function payinIdFromEvent(body: any): string | null {
  const ev = body?.data ?? body;
  const id = ev?.relationships?.transfer?.data?.id;
  return typeof id === 'string' && id ? id : null;
}

export function creditEntries(a: { amountKobo: number; userAcc: string; anchorAcc: string }) {
  return [
    { account_id: a.userAcc, amount: a.amountKobo },       // we now owe the user this naira
    { account_id: a.anchorAcc, amount: -a.amountKobo },    // contra: naira now held at Anchor
  ];
}

export function checkPayin(p: anchor.Payin | null): asserts p is anchor.Payin & { accountId: string } {
  if (!p) throw new Error('payin_not_found');
  if (p.status.toUpperCase() !== 'COMPLETED') throw new Error('payin_not_completed');
  if (p.currency.toUpperCase() !== 'NGN') throw new Error('unsupported_currency');
  if (!Number.isSafeInteger(p.amountKobo) || p.amountKobo <= 0) throw new Error('bad_amount');
  if (!p.accountId) throw new Error('no_account');
}

export async function creditInbound(body: any): Promise<void> {
  const payinId = payinIdFromEvent(body);
  if (!payinId) throw new Error('unparsed_inbound');
  const payin = await anchor.getPayin(payinId);                // authoritative amount/status/account
  checkPayin(payin);
  const cap = Number(process.env.CREDIT_MAX_KOBO ?? 500_000_000);         // N5,000,000: bigger credits get a human look
  if (payin.amountKobo > cap) throw new Error('over_cap_review');

  const sb = db();
  const { data: va } = await sb.from('virtual_accounts').select('user_id').eq('anchor_ref', payin.accountId).maybeSingle();
  if (!va) throw new Error('unknown_account');
  const { data: acct } = await sb.from('accounts').select('id').eq('user_id', va.user_id).eq('kind', 'user_ngn').single();
  if (!acct) throw new Error('user_account_missing');
  const sys = await systemAccounts();
  const { error } = await sb.rpc('post_transaction', {
    p_idem: `anchor:payin:${payin.id}`,                          // a payin can only ever credit once
    p_type: 'deposit', p_user: va.user_id, p_provider: 'anchor', p_ref: payin.id,
    p_meta: { amountKobo: payin.amountKobo, sessionId: payin.sessionId },
    p_entries: creditEntries({ amountKobo: payin.amountKobo, userAcc: acct.id, anchorAcc: sys.ext_anchor }),
  });
  if (error) throw new Error('ledger_post_failed');
  await moveToTreasury(payin.id, payin.accountId, payin.amountKobo);
}

// Withdrawals are paid from the treasury account, so each credited deposit is moved there.
// The reference is fixed per deposit, so a retried webhook cannot move the money twice.
async function moveToTreasury(id: string, fromId: string, amountKobo: number) {
  if ((process.env.ANCHOR_PAYOUT_SOURCE ?? 'treasury') !== 'treasury') return;
  const toId = process.env.ANCHOR_TREASURY_ACCOUNT_ID;
  if (!toId) { console.error('sweep skipped: ANCHOR_TREASURY_ACCOUNT_ID missing'); return; }
  const t = await anchor.createBookTransfer({ amountKobo, fromId, toId, reference: `swp${id.replace(/[^a-z0-9]/gi, '').toLowerCase()}` });
  if (t.state === 'failed') console.error('sweep failed for inbound transfer', id);
}
