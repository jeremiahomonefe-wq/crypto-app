import { db } from '../db.js';
import { verifyBreetRequest, processBreetEvent } from '../breet-sell.js';

// Store first, process second, always 2xx once stored (we own retries via the cron).
export async function handleBreetWebhook(req: Request): Promise<Response> {
  if (req.method !== 'POST') return new Response('method not allowed', { status: 405 });
  if (!verifyBreetRequest(req.headers)) return new Response('unauthorized', { status: 401 });

  const p: any = await req.json().catch(() => null);
  if (!p || typeof p.event !== 'string' || typeof p.id !== 'string' || typeof p.eventId !== 'string') {
    return new Response('bad request', { status: 400 });
  }
  const sb = db();
  let rowId: number | undefined;
  const ins = await sb.from('webhook_events').insert({ provider: 'breet', event_id: p.eventId, payload: p }).select('id').single();
  if (ins.error) {
    if (ins.error.code !== '23505') return new Response('storage error', { status: 500 });   // Breet will retry
    const { data } = await sb.from('webhook_events').select('id').eq('provider', 'breet').eq('event_id', p.eventId).single();
    rowId = data?.id;                                              // duplicate delivery: reprocess only if unfinished
  } else rowId = ins.data.id;

  if (rowId !== undefined) await processBreetEvent(rowId).catch(() => undefined);
  return Response.json({ ok: true });
}
