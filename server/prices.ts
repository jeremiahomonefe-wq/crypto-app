// Indicative prices from Breet's rate calculator (sell side), a converter, 24h change from our own snapshots,
// and price alerts. Prices are information only: the real rate is fixed when a deposit is confirmed.
import { db } from './db.js';
import * as breet from './providers/breet.js';
import { notifyUser } from './notify.js';

export type Price = { usdPerCoin: number; ngnPerUsd: number; at: number };
const cache = new Map<string, Price>();
const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };

export function priceFromCalc(r: { NGNAmount?: unknown; rate?: unknown; cryptoAmount?: unknown }, sampleUsd: number): Omit<Price, 'at'> | null {
  const coins = num(r.cryptoAmount); if (coins <= 0) return null;
  const ngnPerUsd = num(r.rate) > 0 ? num(r.rate) : num(r.NGNAmount) / sampleUsd;
  return ngnPerUsd > 0 ? { usdPerCoin: sampleUsd / coins, ngnPerUsd } : null;
}
export async function priceOf(a: breet.DepositAsset): Promise<Price | null> {
  const hit = cache.get(a.identifier);
  if (hit && Date.now() - hit.at < 60_000) return hit;
  try {
    const p = priceFromCalc(await breet.rateCalc(a.id, 100), 100);
    if (!p) return null;
    const v = { ...p, at: Date.now() }; cache.set(a.identifier, v); return v;
  } catch { return null; }
}

export type Amounts = { usd: number; ngn: number; coin: number };
export function convert(p: Pick<Price, 'usdPerCoin' | 'ngnPerUsd'>, amount: number, from: 'usd' | 'ngn' | 'coin'): Amounts {
  const usd = from === 'usd' ? amount : from === 'ngn' ? amount / p.ngnPerUsd : amount * p.usdPerCoin;
  const r = (n: number, d: number) => Number(n.toFixed(d));
  return { usd: r(usd, 2), ngn: r(usd * p.ngnPerUsd, 2), coin: r(usd / p.usdPerCoin, 8) };
}

async function pool<T, R>(items: T[], n: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k]); } }));
  return out;
}

let insights: { at: number; rows: any[] } | undefined;
export async function listInsights() {
  if (insights && Date.now() - insights.at < 60_000) return insights.rows;
  const assets = (await breet.listDepositAssets()).slice(0, 30);
  const prices = await pool(assets, 4, priceOf);
  // 24h change vs our own snapshots taken ~24h ago (the sweep records them); null until history exists.
  const now = Date.now(); const { data: snaps } = await db().from('price_snapshots').select('identifier,usd,at')
    .in('identifier', assets.map((a) => a.identifier)).gte('at', new Date(now - 26 * 3_600_000).toISOString()).lte('at', new Date(now - 22 * 3_600_000).toISOString());
  const past = new Map<string, { usd: number; d: number }>();
  for (const s of snaps ?? []) { const d = Math.abs(now - 24 * 3_600_000 - new Date(s.at).getTime()); const b = past.get(s.identifier); if (!b || d < b.d) past.set(s.identifier, { usd: Number(s.usd), d }); }
  const rows = assets.map((a, i) => { const p = prices[i]; const before = past.get(a.identifier)?.usd;
    return { id: a.id, identifier: a.identifier, name: a.name, symbol: a.symbol, network: a.network, icon: a.icon, usd: p ? p.usdPerCoin : null, ngn: p ? p.usdPerCoin * p.ngnPerUsd : null, change24h: p && before ? ((p.usdPerCoin - before) / before) * 100 : null }; });
  insights = { at: now, rows }; return rows;
}

// ---- background jobs (run from the cron sweep) ----
export async function snapshotPrices(): Promise<number> {
  const { data: last } = await db().from('price_snapshots').select('at').order('at', { ascending: false }).limit(1);
  if (last?.[0] && Date.now() - new Date(last[0].at).getTime() < 15 * 60_000) return 0;
  const assets = await breet.listDepositAssets();
  const prices = await pool(assets, 4, priceOf);
  const rows = assets.flatMap((a, i) => (prices[i] ? [{ identifier: a.identifier, usd: prices[i]!.usdPerCoin }] : []));
  if (rows.length) await db().from('price_snapshots').insert(rows);
  await db().from('price_snapshots').delete().lt('at', new Date(Date.now() - 7 * 86_400_000).toISOString());
  return rows.length;
}
export const crossed = (dir: string, price: number, target: number) => (dir === 'above' ? price >= target : price <= target);
export async function checkAlerts(): Promise<number> {
  const { data: open } = await db().from('price_alerts').select('id,user_id,identifier,symbol,direction,target_usd').is('triggered_at', null).limit(500);
  if (!open?.length) return 0;
  const assets = new Map((await breet.listDepositAssets()).map((a) => [a.identifier, a]));
  const prices = new Map<string, Price | null>();
  for (const id of new Set(open.map((o) => o.identifier))) { const a = assets.get(id); prices.set(id, a ? await priceOf(a) : null); }
  let fired = 0;
  for (const al of open) {
    const p = prices.get(al.identifier); if (!p || !crossed(al.direction, p.usdPerCoin, Number(al.target_usd))) continue;
    const { data } = await db().from('price_alerts').update({ triggered_at: new Date().toISOString() }).eq('id', al.id).is('triggered_at', null).select('id');
    if (data?.length) { await notifyUser(al.user_id, 'price_alert', { symbol: al.symbol, direction: al.direction, target: Number(al.target_usd), price: p.usdPerCoin }); fired++; }
  }
  return fired;
}
