import { createHmac } from 'node:crypto';
import { db } from '../db.js';
import { safeEqual } from '../breet-sell.js';
import { settleFromAnchor } from '../withdraw.js';
import { creditInbound, CREDIT_EVENTS } from '../collections.js';

// Anchor (docs: Securing your Webhooks): header x-anchor-signature = Base64( hex( HMAC-SHA1(rawBody, webhookToken) ) ).
// Delivery is AtLeastOnce (5 retries on non-200), so duplicates are normal: events are de-duplicated by id.
export function anchorSignatureOk(raw: string, header: string | null | undefined, secret: string): boolean {
  if (!header) return false;
  const expected = Buffer.from(createHmac('sha1', secret).update(raw).digest('hex')).toString('base64');
  return safeEqual(header.trim(), expected);
}

export async function processAnchorEvent(rowId: number): Promise<void> {
  const sb = db();
  const { data: row } = await sb.from('webhook_events').select('id,payload,status,attempts').eq('id', rowId).single();
  if (!row || row.status === 'processed') return;
  try {
    const ev = (row.payload as any)?.data ?? row.payload;
    const type = String(ev?.type ?? '').toLowerCase();
    if (type.startsWith('nip.transfer.')) {
      const tid = ev?.relationships?.transfer?.data?.id;
      if (!tid) throw new Error('no_transfer_id');
      if (type !== 'nip.transfer.initiated') await settleFromAnchor(String(tid));
    } else if (CREDIT_EVENTS.includes(type)) {
      await creditInbound(row.payload);
    } else console.log('anchor event ignored', type);
    await sb.from('webhook_events').update({ status: 'processed', processed_at: new Date().toISOString(), last_error: null }).eq('id', rowId);
  } catch (e) {
    await sb.from('webhook_events').update({ status: 'failed', attempts: row.attempts + 1, last_error: String((e as Error).message).slice(0, 200) }).eq('id', rowId);
  }
}

// Two independent secrets are required: the URL token (?k=, any length) and Anchor's signature
// (Anchor caps its webhook token at 10 characters, so it is not relied on alone).
// ANCHOR_SIGNATURE_MODE=log accepts unsigned requests and logs header NAMES only (for sandbox setup).
export async function handleAnchorWebhook(req: Request): Promise<Response> {
  if (req.method !== 'POST') return new Response('method not allowed', { status: 405 });
  const urlToken = process.env.ANCHOR_WEBHOOK_TOKEN, secret = process.env.ANCHOR_WEBHOOK_SECRET;
  if (!urlToken || !secret) return new Response('not configured', { status: 503 });
  if (!safeEqual(new URL(req.url).searchParams.get('k') ?? '', urlToken)) return new Response('unauthorized', { status: 401 });

  const raw = await req.text();                                   // signature is over the exact bytes
  if ((process.env.ANCHOR_SIGNATURE_MODE ?? 'enforce') === 'log') {
    console.log('anchor webhook headers:', [...req.headers.keys()].join(','));
  } else if (!anchorSignatureOk(raw, req.headers.get(process.env.ANCHOR_SIGNATURE_HEADER ?? 'x-anchor-signature'), secret)) {
    return new Response('unauthorized', { status: 401 });
  }

  let body: any;
  try { body = JSON.parse(raw); } catch { return new Response('bad request', { status: 400 }); }
  const ev = body?.data ?? body;
  if (!ev || typeof ev.id !== 'string') return new Response('bad request', { status: 400 });

  const sb = db();
  let rowId: number | undefined;
  const ins = await sb.from('webhook_events').insert({ provider: 'anchor', event_id: ev.id, payload: body }).select('id').single();
  if (ins.error) {
    if (ins.error.code !== '23505') return new Response('storage error', { status: 500 });
    rowId = (await sb.from('webhook_events').select('id').eq('provider', 'anchor').eq('event_id', ev.id).single()).data?.id;
  } else rowId = ins.data.id;
  if (rowId !== undefined) await processAnchorEvent(rowId).catch(() => undefined);
  return Response.json({ ok: true });
}
