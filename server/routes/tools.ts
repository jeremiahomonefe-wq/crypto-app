import { Hono } from 'hono';
import { db } from '../db.js';
import { requireAuth } from '../auth.js';
import type { AppEnv } from '../session.js';
import * as breet from '../providers/breet.js';
import { allow } from '../ratelimit.js';
import { convert, listInsights, priceOf } from '../prices.js';

export const tools = new Hono<AppEnv>();
tools.use('*', requireAuth);
const findAsset = async (id: unknown) => (await breet.listDepositAssets()).find((a) => a.id === String(id));

// Input: { assetId, amount, from: "usd" | "ngn" | "coin" }. Indicative only: the real rate is fixed when a deposit confirms.
tools.post('/convert', async (c) => {
  const { assetId, amount, from } = c.get('in') ?? {};
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0 || amount > 1e12 || !['usd', 'ngn', 'coin'].includes(from)) return c.json({ error: 'bad_input' }, 400);
  if (!(await allow(`conv:${c.get('uid')}`, 60, 40))) return c.json({ error: 'slow_down' }, 429);
  let a; try { a = await findAsset(assetId); } catch { return c.json({ error: 'provider_unavailable' }, 502); }
  if (!a) return c.json({ error: 'unsupported_asset' }, 422);
  const p = await priceOf(a); if (!p) return c.json({ error: 'rate_unavailable' }, 503);
  return c.json({ ...convert(p, amount, from), usdPerCoin: p.usdPerCoin, ngnPerUsd: p.ngnPerUsd, symbol: a.symbol });
});

tools.post('/prices', async (c) => {
  try { return c.json({ prices: await listInsights() }); } catch { return c.json({ error: 'provider_unavailable' }, 502); }
});

tools.post('/alerts/list', async (c) => {
  const { data } = await db().from('price_alerts').select('id,identifier,symbol,name,direction,target_usd,created_at,triggered_at').eq('user_id', c.get('uid')).order('id', { ascending: false }).limit(50);
  return c.json({ alerts: (data ?? []).map((a) => ({ ...a, target_usd: Number(a.target_usd) })) });
});
// Input: { assetId, direction, target } (target in USD). Max 10 waiting alerts per customer.
tools.post('/alerts/create', async (c) => {
  const uid = c.get('uid'); const { assetId, direction, target } = c.get('in') ?? {};
  if (!['above', 'below'].includes(direction) || typeof target !== 'number' || !Number.isFinite(target) || target <= 0 || target > 1e9) return c.json({ error: 'bad_input' }, 400);
  let a; try { a = await findAsset(assetId); } catch { return c.json({ error: 'provider_unavailable' }, 502); }
  if (!a) return c.json({ error: 'unsupported_asset' }, 422);
  const { count } = await db().from('price_alerts').select('id', { count: 'exact', head: true }).eq('user_id', uid).is('triggered_at', null);
  if ((count ?? 0) >= 10) return c.json({ error: 'too_many_alerts' }, 422);
  const { data, error } = await db().from('price_alerts').insert({ user_id: uid, identifier: a.identifier, symbol: a.symbol, name: a.name, direction, target_usd: target }).select('id').single();
  return error ? c.json({ error: 'server_error' }, 500) : c.json({ id: data.id });
});
tools.post('/alerts/delete', async (c) => {
  const id = Number(c.get('in')?.id); if (!Number.isSafeInteger(id) || id <= 0) return c.json({ error: 'bad_input' }, 400);
  await db().from('price_alerts').delete().eq('id', id).eq('user_id', c.get('uid'));
  return c.json({ ok: true });
});
