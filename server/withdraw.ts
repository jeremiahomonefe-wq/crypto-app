import { db } from './db.js';
import * as anchor from './providers/paystack.js';
import { AnchorError } from './providers/anchor.js';

// Pooled treasury account (default) or the user's own Anchor deposit account.
// Choose with ANCHOR_PAYOUT_SOURCE=treasury|user; treasury needs ANCHOR_TREASURY_ACCOUNT_ID.
export async function sourceAccountId(userId: string): Promise<string> {
  if ((process.env.ANCHOR_PAYOUT_SOURCE ?? 'treasury') === 'user') {
    const { data } = await db().from('profiles').select('anchor_deposit_account_id').eq('id', userId).single();
    if (!data?.anchor_deposit_account_id) throw new Error('no_source_account');
    return data.anchor_deposit_account_id;
  }
  const id = process.env.ANCHOR_TREASURY_ACCOUNT_ID;
  if (!id) throw new Error('no_source_account');
  return id;
}

// Loose own-account check: payouts only go to accounts whose name matches the KYC name.
export function namesMatch(kycName: string, accountName: string): boolean {
  const toks = (s: string) => s.toUpperCase().replace(/[^A-Z\s]/g, ' ').split(/\s+/).filter((t) => t.length > 1);
  const a = new Set(toks(kycName)), b = toks(accountName);
  if (!a.size || !b.length) return false;
  const shared = b.filter((t) => a.has(t)).length;
  return shared >= Math.min(2, a.size, b.length);
}

const settle = async (id: string, outcome: 'processing' | 'completed' | 'failed', transfer?: string) =>
  (await db().rpc('settle_withdrawal', { p_id: id, p_outcome: outcome, p_transfer: transfer ?? null })).data as string | null;

// Anchor references must be lowercase alphanumeric (< 100 chars): a UUID without hyphens fits.
export const transferReference = (wdId: string) => wdId.replace(/-/g, '').toLowerCase();

// Sends the NIP transfer for a ledger-debited withdrawal. Anchor dedupes on `reference`, so re-sending is safe.
// retry=true (sweep): a 4xx may just mean "duplicate reference" after an earlier send we never heard back
// about, so it is NEVER auto-reversed; it is flagged for a human instead.
export async function startTransfer(wdId: string, retry = false): Promise<string> {
  const sb = db();
  const { data: w } = await sb.from('withdrawals')
    .select('id,user_id,amount,status,bank_account_id').eq('id', wdId).single();
  if (!w) throw new Error('not_found');
  if (w.status !== 'pending') return w.status;
  const { data: bank } = await sb.from('bank_accounts').select('anchor_counterparty_id').eq('id', w.bank_account_id).single();
  try {
    const t = await anchor.createNipTransfer({
      amountKobo: Number(w.amount), reference: transferReference(w.id),
      counterpartyId: bank!.anchor_counterparty_id!, reason: 'Withdrawal',
    });
    if (t.state === 'failed') return (await settle(wdId, 'failed', t.id)) ?? 'failed';
    return (await settle(wdId, t.state === 'completed' ? 'completed' : 'processing', t.id)) ?? 'processing';
  } catch (e) {
    // 4xx = Anchor definitively refused: reverse now. Anything else (timeout, 5xx): outcome unknown,
    // leave 'pending' for the sweep to resolve by reference. NEVER reverse on an unknown outcome.
    if (e instanceof AnchorError && e.status >= 400 && e.status < 500) {
      if (!retry) return (await settle(wdId, 'failed')) ?? 'failed';
      await sb.from('withdrawals').update({ needs_review: true, review_note: `anchor_${e.status}_on_retry` }).eq('id', wdId);
    }
    return 'pending';
  }
}

export async function settleFromAnchor(transferId: string): Promise<void> {
  const { data: w } = await db().from('withdrawals').select('id').eq('anchor_transfer_id', transferId).maybeSingle();
  if (!w) throw new Error('unknown_transfer');            // event raced our write: the retry sweep picks it up
  const t = await anchor.getTransfer(transferId);         // truth comes from Anchor's API, not the webhook body
  if (t.state === 'completed') await settle(w.id, 'completed', transferId);
  else if (t.state === 'failed') await settle(w.id, 'failed', transferId);
}

// Resolve withdrawals stuck in pending/processing.
//  - has a transfer id  -> ask Anchor (verify endpoint re-queries the provider) and settle.
//  - no transfer id yet -> the create call's outcome is unknown: re-send with the SAME reference
//    (Anchor dedupes). Never reverse automatically; after 30 min flag for manual review.
export async function sweepWithdrawals(): Promise<number> {
  const sb = db();
  const { data } = await sb.from('withdrawals').select('id,status,anchor_transfer_id,created_at,needs_review')
    .in('status', ['pending', 'processing']).lt('created_at', new Date(Date.now() - 2 * 60_000).toISOString())
    .order('created_at').limit(25);
  for (const w of data ?? []) {
    try {
      if (w.anchor_transfer_id) {
        const t = await anchor.getTransfer(w.anchor_transfer_id);
        if (t.state === 'completed') await settle(w.id, 'completed', t.id);
        else if (t.state === 'failed') await settle(w.id, 'failed', t.id);
      } else if (!w.needs_review) {
        await startTransfer(w.id, true);
        if (Date.now() - new Date(w.created_at).getTime() > 30 * 60_000) {
          await sb.from('withdrawals').update({ needs_review: true, review_note: 'no_transfer_id_after_30m' }).eq('id', w.id).eq('status', 'pending');
        }
      }
    } catch { /* leave for next sweep */ }
  }
  return data?.length ?? 0;
}
