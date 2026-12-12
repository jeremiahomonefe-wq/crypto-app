// Breet API adapter. Endpoints below are confirmed from docs.breet.io:
//   GET /trades/assets   POST /trades/sell/assets/{id}/generate-address   GET /trades/transactions/{id}
//   POST /payments/withdraw/address                  POST /payments/fiat-to-usd
//   GET  /payments/withdrawal/{id}   GET /users/fetch-integration (balances)   POST /trades/sell/mock-trade (sandbox)
// Never expose x-app-secret or the transaction PIN to the browser or to logs.
import { env } from '../config.js';

const BASE = 'https://api.breet.io/v1';

export class BreetError extends Error {
  constructor(public status: number, message: string) { super(message); this.name = 'BreetError'; }
}

async function breet<T = any>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(BASE + path, {
    method: init.method ?? 'GET',
    headers: {
      'x-app-id': env('BREET_APP_ID'),
      'x-app-secret': env('BREET_APP_SECRET'),
      'X-Breet-Env': process.env.BREET_ENV ?? 'sandbox',
      'Content-Type': 'application/json',
    },
    body: init.body ? JSON.stringify(init.body) : undefined,
    signal: AbortSignal.timeout(20_000),
    });
  } catch { throw new BreetError(0, 'breet_unreachable'); }       // status 0 = outcome unknown
  const j: any = await res.json().catch(() => ({}));
  if (!res.ok || j.success === false) throw new BreetError(res.status, String(j.message ?? 'breet_error').slice(0, 200));
  return j.data as T;
}

// Everything Breet supports for deposits, straight from GET /trades/assets (names, networks, icons, minimum
// deposit in USD, current NGN rate). Cached 10 minutes. Optionally narrowed with SELL_ASSET_ALLOWLIST
// (comma-separated identifiers or symbols, e.g. "USDT,USDC,BTC").
export type DepositAsset = { id: string; identifier: string; name: string; symbol: string; network: string; icon?: string; txLink?: string; minimumUsd: number; rateNgn?: number; confirmations?: number };
const PRIORITY = ['USDT', 'USDC', 'BTC', 'ETH', 'SOL', 'TRX', 'BNB'];
const httpsOnly = (u: unknown) => (typeof u === 'string' && u.startsWith('https://') ? u : undefined);   // never render javascript:/data: URLs
let assetCache: { at: number; list: DepositAsset[] } | undefined;

export function mapDepositAssets(raw: any[], allowlist = ''): DepositAsset[] {
  const allow = allowlist.split(',').map((x) => x.trim().toUpperCase()).filter(Boolean);
  return (Array.isArray(raw) ? raw : [])
    .filter((a) => a && a.id && a.identifier && a.isActive !== false
      && (!allow.length || allow.includes(String(a.identifier).toUpperCase()) || allow.includes(String(a.symbol).toUpperCase())))
    .map((a) => ({
      id: String(a.id), identifier: String(a.identifier), name: String(a.name ?? a.symbol), symbol: String(a.symbol ?? '').toUpperCase(),
      network: String(a.network ?? '').replace(/_/g, ' '), icon: httpsOnly(a.icon), txLink: httpsOnly(a.txLink),
      minimumUsd: Number(a.minimum) || 0, rateNgn: Number(a.rate?.NGN) || undefined, confirmations: Number(a.confirmations) || undefined,
    }))
    .sort((x, y) => {
      const px = PRIORITY.indexOf(x.symbol), py = PRIORITY.indexOf(y.symbol);
      return (px < 0 ? 99 : px) - (py < 0 ? 99 : py) || x.name.localeCompare(y.name);
    });
}
export async function listDepositAssets(): Promise<DepositAsset[]> {
  if (assetCache && Date.now() - assetCache.at < 600_000) return assetCache.list;
  const list = mapDepositAssets(await breet<any[]>('/trades/assets'), process.env.SELL_ASSET_ALLOWLIST);
  assetCache = { at: Date.now(), list };
  return list;
}

// Indicative sell-side conversion for a USD amount: how many coins, what rate (docs: Rate Calculator). Public data.
export const rateCalc = (assetId: string, amountInUsd: number) =>
  breet<{ NGNAmount?: number | string; rate?: number | string; cryptoAmount?: number | string }>(`/trades/pbc/sell/rate-calculator/${encodeURIComponent(assetId)}`, { method: 'POST', body: { amountInUSD: amountInUsd, currency: 'ngn' } });

// One permanent address per user per asset. `label` = our user id. No autoSettlement:
// naira lands in OUR Breet balance and we credit the user in our own ledger.
export const generateAddress = (assetId: string, label: string) =>
  breet<{ id: string; address: string }>(`/trades/sell/assets/${encodeURIComponent(assetId)}/generate-address`, {
    method: 'POST', body: { label },
  });

export type BreetTx = {
  id: string; amount: number; status: string; currency?: string; walletCredited?: boolean;
  address: string; asset?: string; amountReceived?: number; rate?: number; txHash?: string;
};
export const getTransaction = (id: string) => breet<BreetTx>(`/trades/transactions/${encodeURIComponent(id)}`);

// Buy flow building blocks (used in the next step). `amount` is in USD; Breet debits your USD balance.
export const withdrawCrypto = (i: { amountUsd: number; walletAddress: string; token: string; network: string; externalId: string }) =>
  breet<{ id: string }>('/payments/withdraw/address', { method: 'POST', body: {
    amount: i.amountUsd, pin: env('BREET_TX_PIN'), walletAddress: i.walletAddress,
    token: i.token, network: i.network, externalId: i.externalId,
  } });
export const fiatToUsd = (amountNgn: number) => breet('/payments/fiat-to-usd', { method: 'POST', body: { amount: amountNgn } });
// Accepts Breet's withdrawal id OR our externalId (docs: "retrieve a withdrawal by its ID or external ID").
export type BreetWithdrawal = { id: string; status: string; txHash?: string; externalId?: string };
export const getWithdrawal = (idOrExternal: string) =>
  breet<BreetWithdrawal>(`/payments/withdrawal/${encodeURIComponent(idOrExternal)}`);
export async function findWithdrawal(idOrExternal: string): Promise<BreetWithdrawal | null> {
  try { return await getWithdrawal(idOrExternal); }
  catch (e) { if (e instanceof BreetError && e.status === 404) return null; throw e; }
}

export const mapWithdrawalStatus = (s: unknown): 'completed' | 'failed' | 'processing' => {
  const v = String(s ?? '').toLowerCase();
  if (v === 'completed') return 'completed';
  if (v === 'reversed' || v === 'rejected' || v === 'failed' || v === 'cancelled') return 'failed';   // Breet refunds its own balance
  return 'processing';
};

// What a failed withdrawal request means for the order. Per Breet's docs, validation/limit/balance errors
// are rejected BEFORE anything is debited, so they are safe to refund; duplicates just need a later retry.
export type SendVerdict = 'retry_later' | 'float_low' | 'refund' | 'unknown';
export function classifySendError(status: number, message: string): SendVerdict {
  const m = message.toLowerCase();
  if (m.includes('duplicate')) return 'retry_later';          // same USD amount to same address within 1 minute
  if (m.includes('insufficient')) return 'float_low';
  if (status === 400 || status === 422) return 'refund';
  return 'unknown';                                           // 401/403 (our config), 429, 5xx, network: never guess
}

// Balances in MAJOR units (naira / dollars, decimals), from the integration record.
export async function getBalances(): Promise<{ ngn: number; usd: number }> {
  const d: any = await breet('/users/fetch-integration');
  const bal = (c: string) => Number((d.fiatWallets ?? []).find((w: any) => w.currency === c)?.balance ?? 0);
  return { ngn: bal('ngn'), usd: bal('usd') };
}
