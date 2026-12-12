import { Hono } from 'hono';
import { db } from '../db.js';
import { requireAuth } from '../auth.js';
import { unsealField, type AppEnv } from '../session.js';
import { pinGate, COOLING_MS } from '../pingate.js';
import { addressOk, isIdemKey, isUuid, parseUsdCents } from '../validate.js';
import { quoteKobo, referenceRate, startBuy, withSpread } from '../buy.js';

export const buy = new Hono<AppEnv>();
buy.use('*', requireAuth);

// BUY_ASSETS = {"USDT:TRC20":{"networkFeeUsd":1},"USDC:BASE":{}}  (names must match Breet's supported assets)
const assets = (): Record<string, { networkFeeUsd?: number }> => JSON.parse(process.env.BUY_ASSETS ?? '{}');
const split = (k: string) => { const [token, network] = k.split(':'); return { token, network }; };
const num = (k: string, d: number) => Number(process.env[k] ?? d);

buy.post('/assets', (c) => c.json({ assets: Object.keys(assets()).map(split) }));

// Input: { asset: "USDT:TRC20", usd: 50 }
buy.post('/quote', async (c) => {
  const uid = c.get('uid');
  const { asset, usd } = c.get('in') ?? {};
  const cfg = assets()[String(asset)];
  const cents = parseUsdCents(usd);
  if (!cfg || !cents || cents < num('BUY_MIN_USD', 10) * 100 || cents > num('BUY_MAX_USD', 500) * 100) return c.json({ error: 'bad_input' }, 400);

  const sb = db();
  const { count } = await sb.from('buy_quotes').select('id', { count: 'exact', head: true })
    .eq('user_id', uid).gt('created_at', new Date(Date.now() - 60_000).toISOString());
  if ((count ?? 0) >= 10) return c.json({ error: 'slow_down' }, 429);

  const ref = await referenceRate();
  if (!ref) return c.json({ error: 'rate_unavailable' }, 503);
  const rate = withSpread(ref, num('BUY_SPREAD_BPS', 200));
  const ngnKobo = quoteKobo(cents, rate);
  const { token, network } = split(String(asset));
  const { data: q, error } = await sb.from('buy_quotes').insert({
    user_id: uid, token, network, usd_cents: cents, ngn_kobo: ngnKobo, rate, expires_at: new Date(Date.now() + 60_000).toISOString(),
  }).select('id,expires_at').single();
  if (error) return c.json({ error: 'server_error' }, 500);
  // Breet's default is that the recipient pays the network fee (it is deducted from the amount sent).
  return c.json({ quoteId: q.id, usd: cents / 100, ngnKobo, rate, expiresAt: q.expires_at, networkFeeUsd: cfg.networkFeeUsd ?? null });
});

buy.post('/destinations', async (c) => {
  const { data } = await db().from('crypto_destinations').select('id,token,network,address,active_after')
    .eq('user_id', c.get('uid')).is('deleted_at', null).order('created_at');
  return c.json({ destinations: (data ?? []).map((d) => ({
    id: d.id, token: d.token, network: d.network, addressHint: `${d.address.slice(0, 6)}…${d.address.slice(-4)}`, usableAt: d.active_after })) });
});

// Input: { asset, address: Sealed("address"), pin: Sealed("pin") }. New addresses wait COOLING_HOURS (sends are irreversible).
buy.post('/destinations/add', async (c) => {
  const uid = c.get('uid');
  const input = c.get('in');
  if (!assets()[String(input.asset)]) return c.json({ error: 'bad_input' }, 400);
  const { token, network } = split(String(input.asset));
  let address: string;
  try { address = (await unsealField(input.address, 'address')).trim(); } catch { return c.json({ error: 'bad_input' }, 400); }
  if (!addressOk(network, address)) return c.json({ error: 'bad_address' }, 422);

  const denied = await pinGate(c, input.pin);
  if (denied) return denied;

  const sb = db();
  const { data: p } = await sb.from('profiles').select('kyc_status').eq('id', uid).single();
  if (p?.kyc_status !== 'verified') return c.json({ error: 'kyc_required' }, 403);
  const { data: dup } = await sb.from('crypto_destinations').select('id').eq('user_id', uid)
    .eq('token', token).eq('network', network).eq('address', address).is('deleted_at', null).maybeSingle();
  if (dup) return c.json({ id: dup.id });
  const { count } = await sb.from('crypto_destinations').select('id', { count: 'exact', head: true }).eq('user_id', uid).is('deleted_at', null);
  if ((count ?? 0) >= 5) return c.json({ error: 'too_many_destinations' }, 422);

  const { data: row, error } = await sb.from('crypto_destinations').insert({
    user_id: uid, token, network, address, active_after: new Date(Date.now() + COOLING_MS).toISOString(),
  }).select('id,active_after').single();
  if (error) return c.json({ error: 'server_error' }, 500);
  return c.json({ id: row.id, usableAt: row.active_after });
});

// Input: { quoteId, destinationId, key, pin: Sealed("pin") }
buy.post('/execute', async (c) => {
  const uid = c.get('uid');
  const input = c.get('in');
  if (!isUuid(input.quoteId) || !isUuid(input.destinationId) || !isIdemKey(input.key)) return c.json({ error: 'bad_input' }, 400);
  const denied = await pinGate(c, input.pin);
  if (denied) return denied;

  const sb = db();
  const { data: p } = await sb.from('profiles').select('kyc_status').eq('id', uid).single();
  if (p?.kyc_status !== 'verified') return c.json({ error: 'kyc_required' }, 403);

  const { data: id, error } = await sb.rpc('request_buy', {
    p_user: uid, p_quote: input.quoteId, p_dest: input.destinationId, p_idem: input.key,
    p_daily_limit_cents: Math.round(num('BUY_DAILY_USD', 1000) * 100),
  });
  if (error) {
    const known = ['insufficient funds', 'quote_expired', 'quote_used', 'bad_quote', 'daily_limit', 'destination_cooling_off', 'destination_mismatch', 'bad_destination']
      .find((k) => error.message.includes(k));
    return c.json({ error: known ? known.replace(' ', '_') : 'server_error' }, known ? 422 : 500);
  }
  return c.json({ id, status: await startBuy(id as string) });     // 'pending' = outcome pending: the sweep resolves it
});

buy.post('/status', async (c) => {
  const { data } = await db().from('buy_orders').select('id,token,network,usd_cents,ngn_kobo,status,tx_hash,created_at,settled_at')
    .eq('id', String(c.get('in')?.id ?? '')).eq('user_id', c.get('uid')).maybeSingle();
  return data ? c.json(data) : c.json({ error: 'not_found' }, 404);
});

// Input: { id, pin }.
buy.post('/destinations/remove', async (c) => {
  const input = c.get('in') ?? {};
  if (!isUuid(input.id)) return c.json({ error: 'bad_input' }, 400);
  const denied = await pinGate(c, input.pin);
  if (denied) return denied;
  const { data } = await db().from('crypto_destinations').update({ deleted_at: new Date().toISOString() }).eq('id', input.id).eq('user_id', c.get('uid')).is('deleted_at', null).select('id');
  return data?.length ? c.json({ ok: true }) : c.json({ error: 'not_found' }, 404);
});
