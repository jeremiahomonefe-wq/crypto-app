import { createHmac } from 'node:crypto';
import { db } from '../db.js';
import { safeEqual, systemAccounts } from '../breet-sell.js';
import { verifyCheckout } from '../providers/paystack.js';
import { settleFromAnchor } from '../withdraw.js';
import { creditEntries } from '../collections.js';

// A non-200 reply makes Paystack retry; p_idem stops a payment being credited twice.
export async function handlePaystack(req: Request): Promise<Response> {
  if (req.method !== 'POST') return new Response('method not allowed', { status: 405 });
  const raw = await req.text(), key = process.env.PAYSTACK_SECRET_KEY;
  if (!key || !safeEqual(req.headers.get('x-paystack-signature') ?? '', createHmac('sha512', key).update(raw).digest('hex'))) return new Response('unauthorized', { status: 401 });
  try {
    const ev = JSON.parse(raw);
    if (ev.event === 'charge.success') await credit(String(ev.data.reference));
    else if (String(ev.event).startsWith('transfer.')) await settleFromAnchor(String(ev.data.transfer_code));
    return Response.json({ ok: true });
  } catch (e) { console.error('paystack webhook failed', (e as Error).message); return new Response('retry', { status: 500 }); }
}

async function credit(ref: string) {
  const t = await verifyCheckout(ref);                        // never trust the webhook body for money
  const uid = t.metadata?.uid, kobo = Number(t.amount);
  if (t.status !== 'success' || t.currency !== 'NGN' || !uid || !Number.isSafeInteger(kobo) || kobo <= 0) throw new Error('not_creditable');
  const sb = db();
  const { data: a } = await sb.from('accounts').select('id').eq('user_id', uid).eq('kind', 'user_ngn').single();
  if (!a) throw new Error('user_account_missing');
  const { error } = await sb.rpc('post_transaction', { p_idem: `paystack:${ref}`, p_type: 'deposit', p_user: uid, p_provider: 'paystack', p_ref: ref,
    p_meta: { amountKobo: kobo }, p_entries: creditEntries({ amountKobo: kobo, userAcc: a.id, anchorAcc: (await systemAccounts()).ext_anchor }) });
  if (error) throw new Error('ledger_post_failed');
}
