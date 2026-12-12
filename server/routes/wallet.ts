import { Hono } from 'hono';
import { db } from '../db.js';
import { requireAuth } from '../auth.js';
import type { AppEnv } from '../session.js';
import * as breet from '../providers/breet.js';
import { buildTxDetail } from '../txdetail.js';
import { parseHistoryFilter, parsePeriod } from '../validate.js';
import { allow } from '../ratelimit.js';
import { buildStatement, toCsv, toPdf, wat } from '../statement.js';

export const wallet = new Hono<AppEnv>();
wallet.use('*', requireAuth);

const ZERO = { deposits: 0, cryptoTotal: 0, usdTotal: 0, ngnKobo: 0 };
type Stat = typeof ZERO;
async function statsFor(uid: string): Promise<Map<string, Stat>> {
  const { data } = await db().rpc('asset_stats', { p_user: uid });
  return new Map((data ?? []).map((r: any) => [r.identifier, { deposits: Number(r.deposits), cryptoTotal: Number(r.crypto_total), usdTotal: Number(r.usd_total), ngnKobo: Number(r.ngn_kobo) }]));
}
const pub = (a: breet.DepositAsset) => ({ id: a.id, identifier: a.identifier, name: a.name, symbol: a.symbol, network: a.network, icon: a.icon, minimumUsd: a.minimumUsd, rateNgn: a.rateNgn, confirmations: a.confirmations });

// Every asset Breet supports, each with this customer's own totals (received / converted to naira).
wallet.post('/assets', async (c) => {
  let list: breet.DepositAsset[];
  try { list = await breet.listDepositAssets(); } catch { return c.json({ error: 'provider_unavailable' }, 502); }
  const stats = await statsFor(c.get('uid'));
  return c.json({ assets: list.map((a) => ({ ...pub(a), received: stats.get(a.identifier) ?? ZERO })) });
});

// One asset: totals, the customer's permanent deposit address (if they already have one), recent deposits.
wallet.post('/asset', async (c) => {
  const uid = c.get('uid'); const id = String(c.get('in')?.id ?? '');
  let a: breet.DepositAsset | undefined;
  try { a = (await breet.listDepositAssets()).find((x) => x.id === id); } catch { return c.json({ error: 'provider_unavailable' }, 502); }
  if (!a) return c.json({ error: 'unsupported_asset' }, 404);
  const [stats, addr, dep] = await Promise.all([
    statsFor(uid),
    db().from('deposit_addresses').select('address').eq('user_id', uid).eq('asset', a.identifier).eq('network', a.network).maybeSingle(),
    db().rpc('asset_deposits', { p_user: uid, p_identifier: a.identifier, p_limit: 10 }),
  ]);
  return c.json({
    asset: pub(a), received: stats.get(a.identifier) ?? ZERO, address: addr.data?.address ?? null,
    deposits: (dep.data ?? []).map((r: any) => ({ entryId: Number(r.entry_id), amountKobo: Number(r.amount), createdAt: r.created_at, crypto: r.crypto === null ? null : Number(r.crypto) })),
  });
});

// The customer's own permanent deposit addresses (Crypto Settings).
wallet.post('/addresses', async (c) => {
  const { data } = await db().from('deposit_addresses').select('asset,network,address,created_at').eq('user_id', c.get('uid')).order('created_at', { ascending: false }).limit(60);
  const assets = new Map((await breet.listDepositAssets().catch(() => [])).map((a) => [a.identifier, a] as const));
  return c.json({ addresses: (data ?? []).map((r) => { const a = assets.get(r.asset); return { identifier: r.asset, name: a?.name ?? r.asset, symbol: a?.symbol ?? r.asset, network: a?.network ?? r.network, icon: a?.icon, address: r.address }; }) });
});

// Balance + 20 movements, optionally filtered. Input: { types?, status?, from?, to?, before? } (all validated).
wallet.post('/overview', async (c) => {
  const uid = c.get('uid');
  const f = parseHistoryFilter(c.get('in'));
  if (!f) return c.json({ error: 'bad_input' }, 400);
  const { data: acct } = await db().from('accounts').select('id,balance').eq('user_id', uid).eq('kind', 'user_ngn').single();
  if (!acct) return c.json({ error: 'not_found' }, 404);
  const { data: rows } = await db().rpc('list_entries', { p_user: uid, p_types: f.types, p_status: f.status, p_from: f.from, p_to: f.to, p_before: f.before, p_limit: 20 });
  return c.json({ balanceKobo: acct.balance, entries: (rows ?? []).map((r: any) => ({ id: Number(r.id), amount: Number(r.amount), balance_after: Number(r.balance_after), created_at: r.created_at, transactions: { type: r.type, status: r.status } })) });
});

// Input: { from: "YYYY-MM-DD", to: "YYYY-MM-DD", format: "pdf" | "csv" }. Built from the ledger; max 366 days.
wallet.post('/statement', async (c) => {
  const uid = c.get('uid'); const i = c.get('in') ?? {};
  const per = parsePeriod(i.from, i.to); const format = i.format === 'csv' ? 'csv' : i.format === 'pdf' ? 'pdf' : null;
  if (!per || !format) return c.json({ error: 'bad_input' }, 400);
  if (!(await allow(`stmt:${uid}`, 600, 6))) return c.json({ error: 'slow_down' }, 429);
  const sb = db();
  const { data: acct } = await sb.from('accounts').select('id').eq('user_id', uid).eq('kind', 'user_ngn').single();
  if (!acct) return c.json({ error: 'not_found' }, 404);
  const [prev, ents, prof, va] = await Promise.all([
    sb.from('ledger_entries').select('balance_after').eq('account_id', acct.id).lt('created_at', per.from).order('id', { ascending: false }).limit(1),
    sb.rpc('statement_entries', { p_user: uid, p_from: per.from, p_to: per.to }),
    sb.from('profiles').select('full_name').eq('id', uid).single(),
    sb.from('virtual_accounts').select('account_number').eq('user_id', uid).maybeSingle(),
  ]);
  const entries = (ents.data ?? []).map((e: any) => ({ ...e, id: Number(e.id), amount: Number(e.amount), balance_after: Number(e.balance_after) }));
  const st = buildStatement(Number(prev.data?.[0]?.balance_after ?? 0), entries);
  const data = format === 'csv' ? Buffer.from('\uFEFF' + toCsv(st), 'utf8') : toPdf(st, { holder: prof.data?.full_name ?? 'Account holder', account: va.data?.account_number ?? '-', from: per.label[0], to: per.label[1], generated: wat(new Date().toISOString()) });
  return c.json({ filename: `statement_${per.label[0]}_to_${per.label[1]}.${format}`, mime: format === 'csv' ? 'text/csv' : 'application/pdf', dataB64: data.toString('base64'), count: st.lines.length, truncated: entries.length >= 5000 });
});

// Full details of ONE transaction. The ledger entry must sit on this customer's own account, so another
// customer's id returns "not found", never their data.
wallet.post('/transaction', async (c) => {
  const uid = c.get('uid'); const entryId = Number(c.get('in')?.id);
  if (!Number.isSafeInteger(entryId) || entryId <= 0) return c.json({ error: 'bad_input' }, 400);
  const sb = db();
  const { data: acct } = await sb.from('accounts').select('id').eq('user_id', uid).eq('kind', 'user_ngn').single();
  const { data: entry } = acct ? await sb.from('ledger_entries').select('id,amount,balance_after,created_at,txn_id').eq('id', entryId).eq('account_id', acct.id).maybeSingle() : { data: null };
  if (!entry) return c.json({ error: 'not_found' }, 404);
  const { data: txn } = await sb.from('transactions').select('id,type,status,meta').eq('id', entry.txn_id).single();
  if (!txn) return c.json({ error: 'not_found' }, 404);

  let withdrawal, buy;
  if (txn.type === 'withdrawal') {
    const { data: w } = await sb.from('withdrawals').select('amount,fee,status,settled_at,bank_account_id').eq('transaction_id', txn.id).maybeSingle();
    if (w) { const { data: bank } = await sb.from('bank_accounts').select('bank_name,account_number,account_name').eq('id', w.bank_account_id).maybeSingle(); withdrawal = { ...w, bank }; }
  } else if (txn.type === 'buy') {
    buy = (await sb.from('buy_orders').select('usd_cents,ngn_kobo,token,network,address,status,tx_hash').eq('transaction_id', txn.id).maybeSingle()).data;
  }
  const assets = new Map((await breet.listDepositAssets().catch(() => [])).map((a) => [a.identifier, a] as const));
  return c.json(buildTxDetail({ entry, txn, withdrawal, buy, assets }));
});

// Input: { assetId } (an id from /wallet/assets, re-validated against Breet's live list). Needs KYC.
// One permanent address per customer per asset: created once, then simply returned.
wallet.post('/deposit-address', async (c) => {
  const uid = c.get('uid');
  const assetId = String(c.get('in')?.assetId ?? '');
  let a: breet.DepositAsset | undefined;
  try { a = (await breet.listDepositAssets()).find((x) => x.id === assetId); } catch { return c.json({ error: 'provider_unavailable' }, 502); }
  if (!a) return c.json({ error: 'unsupported_asset' }, 422);

  const sb = db();
  const { data: p } = await sb.from('profiles').select('kyc_status').eq('id', uid).single();
  if (p?.kyc_status !== 'verified') return c.json({ error: 'kyc_required' }, 403);

  const reply = (address: string) => c.json({ address, minimumUsd: a!.minimumUsd, confirmations: a!.confirmations ?? null });
  const existing = () => sb.from('deposit_addresses').select('address').eq('user_id', uid).eq('asset', a!.identifier).eq('network', a!.network).maybeSingle();
  const have = (await existing()).data;
  if (have) return reply(have.address);

  try {
    let g;
    try { g = await breet.generateAddress(a.id, uid); }
    catch (e) { if (e instanceof breet.BreetError && e.status === 404) g = await breet.generateAddress(a.identifier, uid); else throw e; }   // docs call both "asset id"
    await sb.from('deposit_addresses').insert({ user_id: uid, asset: a.identifier, network: a.network, address: g.address, breet_ref: g.id });
    return reply(g.address);
  } catch {
    const again = (await existing()).data;                        // lost a race with a parallel request
    return again ? reply(again.address) : c.json({ error: 'provider_unavailable' }, 502);
  }
});
