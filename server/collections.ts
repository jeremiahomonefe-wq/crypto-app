// Collections (Option A): user pays their Reserved Account -> Anchor sends `payin.received` ->
// we FETCH the PayIn from Anchor (GET /pay/payin/:id) -> credit the user in OUR ledger.
// Fails CLOSED: anything not positively confirmed by Anchor's API is never credited.
import { db } from './db.js';
import { systemAccounts } from './breet-sell.js';
import * as anchor from './providers/anchor.js';

export const CREDIT_EVENTS = ['payin.received'];

export function payinIdFromEvent(body: any): string | null {
  const ev = body?.data ?? body;
  const id = ev?.relationships?.payIn?.data?.id;
  return typeof id === 'string' && id ? id : null;
}

export function creditEntries(a: { amountKobo: number; userAcc: string; anchorAcc: string }) {
  return [
    { account_id: a.userAcc, amount: a.amountKobo },       // we now owe the user this naira
    { account_id: a.anchorAcc, amount: -a.amountKobo },    // contra: naira now held at Anchor
  ];
}

export function checkPayin(p: anchor.Payin | null): asserts p is anchor.Payin & { reservedAccountId: string } {
  if (!p) throw new Error('payin_not_found');
  if (p.status.toUpperCase() !== 'COMPLETED') throw new Error('payin_not_completed');
  if (p.currency.toUpperCase() !== 'NGN') throw new Error('unsupported_currency');
  if (!Number.isSafeInteger(p.amountKobo) || p.amountKobo <= 0) throw new Error('bad_amount');
  if (!p.reservedAccountId) throw new Error('no_reserved_account');
}

export async function creditInbound(body: any): Promise<void> {
  const payinId = payinIdFromEvent(body);
  if (!payinId) throw new Error('unparsed_inbound');
  const payin = await anchor.getPayin(payinId);                // authoritative amount/status/account
  checkPayin(payin);
  const cap = Number(process.env.CREDIT_MAX_KOBO ?? 500_000_000);         // N5,000,000: bigger credits get a human look
  if (payin.amountKobo > cap) throw new Error('over_cap_review');

  const sb = db();
  const { data: va } = await sb.from('virtual_accounts').select('user_id').eq('anchor_ref', payin.reservedAccountId).maybeSingle();
  if (!va) throw new Error('unknown_reserved_account');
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
}
