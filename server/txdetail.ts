// Builds the "transaction details" screen for one ledger entry. Pure function: all inputs are rows the caller
// already proved belong to the signed-in customer. Only customer-safe fields are included (no provider ids).
import { crypto, maskTail, ngn, shortRef, usd } from './fmt.js';
import type { DepositAsset } from './providers/breet.js';

export type Row = { label: string; value: string; mono?: boolean; copy?: boolean };
export type TxDetail = {
  id: number; type: string; status: string; title: string; amountKobo: number; balanceAfterKobo: number; createdAt: string; reference: string;
  rows: Row[]; asset?: { identifier: string; symbol: string; name: string; icon?: string; network: string }; explorerUrl?: string; note?: string;
};
type In = {
  entry: { id: number; amount: number; balance_after: number; created_at: string };
  txn: { id: string; type: string; status: string; meta: any };
  withdrawal?: { amount: number; fee: number; status: string; settled_at: string | null; bank?: { bank_name: string | null; account_number: string; account_name: string } | null } | null;
  buy?: { usd_cents: number; ngn_kobo: number; token: string; network: string; address: string; status: string; tx_hash: string | null } | null;
  assets?: Map<string, DepositAsset>;
};
const TITLES: Record<string, string> = { sell: 'Crypto sold', deposit: 'Naira deposit', withdrawal: 'Withdrawal', buy: 'Crypto purchase', reversal: 'Refund', fee: 'Fee' };
const STATUS: Record<string, string> = { completed: 'Completed', pending: 'Processing', failed: 'Failed' };
const NOTE: Record<string, string> = {
  pending: 'This is still being processed. It will update here automatically.',
  failed: 'This did not go through. Anything debited has been returned to your balance.',
};

export function buildTxDetail(i: In): TxDetail {
  const { entry, txn } = i, m = txn.meta ?? {};
  const rows: Row[] = [];
  let asset: TxDetail['asset']; let explorerUrl: string | undefined;
  const add = (label: string, value: string | undefined | null, extra: Partial<Row> = {}) => { if (value) rows.push({ label, value, ...extra }); };

  if (txn.type === 'sell') {
    const a = i.assets?.get(String(m.identifier));
    if (a) asset = { identifier: a.identifier, symbol: a.symbol, name: a.name, icon: a.icon, network: a.network };
    add('Asset', a?.name ?? 'Crypto'); add('Network', a?.network);
    if (typeof m.cryptoAmount === 'number') add('Amount received', crypto(m.cryptoAmount, a?.symbol));
    if (typeof m.usd === 'number') add('Value', usd(m.usd));
    if (typeof m.rate === 'number') add('Rate', `${ngn(m.rate * 100)} per $1`);
    if (typeof m.grossKobo === 'number') add('Converted to naira', ngn(m.grossKobo));
    if (m.feeKobo) add('Fee', ngn(m.feeKobo));
    add('Naira credited', ngn(entry.amount));
    if (m.txHash) { add('Transaction hash', String(m.txHash), { mono: true, copy: true }); if (a?.txLink) explorerUrl = a.txLink + m.txHash; }
  } else if (txn.type === 'deposit') {
    add('Amount', ngn(entry.amount)); add('Method', 'Bank transfer to your naira account');
    if (m.sessionId) add('Bank reference', String(m.sessionId).slice(-12), { mono: true, copy: true });
  } else if (txn.type === 'withdrawal') {
    const w = i.withdrawal;
    if (w) {
      add('Amount sent', ngn(w.amount)); if (w.fee) add('Fee', ngn(w.fee)); add('Total debited', ngn(w.amount + w.fee));
      add('Bank', w.bank?.bank_name); add('Account name', w.bank?.account_name); if (w.bank) add('Account number', maskTail(w.bank.account_number), { mono: true });
      if (w.settled_at && w.status === 'completed') add('Completed', new Date(w.settled_at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }));
    } else add('Amount', ngn(Math.abs(entry.amount)));
  } else if (txn.type === 'buy') {
    const b = i.buy;
    if (b) {
      asset = { identifier: `${b.token}:${b.network}`, symbol: b.token, name: b.token, network: b.network };
      add('Asset', `${b.token} (${b.network})`); add('Amount bought', usd(b.usd_cents / 100)); add('Rate', `${ngn(Number(m.rate) * 100)} per $1`);
      add('Naira paid', ngn(b.ngn_kobo)); add('Sent to', `${b.address.slice(0, 6)}…${b.address.slice(-4)}`, { mono: true });
      if (b.tx_hash) add('Transaction hash', b.tx_hash, { mono: true, copy: true });
    } else add('Amount', ngn(Math.abs(entry.amount)));
  } else if (txn.type === 'reversal') {
    add('Amount refunded', ngn(entry.amount));
    add('Reason', m.withdrawal ? 'Your withdrawal could not be completed' : m.buy ? 'Your crypto purchase could not be completed' : 'Reversed');
  } else add('Amount', ngn(Math.abs(entry.amount)));

  add('Status', STATUS[txn.status] ?? txn.status);
  add('Reference', shortRef(txn.id), { mono: true, copy: true });
  return { id: entry.id, type: txn.type, status: txn.status, title: TITLES[txn.type] ?? 'Transaction', amountKobo: entry.amount, balanceAfterKobo: entry.balance_after,
    createdAt: entry.created_at, reference: shortRef(txn.id), rows, asset, explorerUrl, note: NOTE[txn.status] };
}
