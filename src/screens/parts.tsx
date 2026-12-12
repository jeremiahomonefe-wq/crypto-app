import { ArrowDown, ArrowUpRight, ArrowsClockwise, Plus, ArrowUUpLeft, Receipt } from '@phosphor-icons/react';
import { fmtSigned, timeAgo } from '../lib/api';

export type Entry = { id: number; amount: number; balance_after: number; created_at: string; transactions: { type: string; status: string } | { type: string; status: string }[] | null };
export const txOf = (e: Entry) => (Array.isArray(e.transactions) ? e.transactions[0] : e.transactions) ?? { type: 'other', status: 'completed' };

export const META: Record<string, { title: string; icon: typeof ArrowDown; tone: string }> = {
  sell: { title: 'Crypto sold', icon: ArrowsClockwise, tone: 'in' }, deposit: { title: 'Naira deposit', icon: ArrowDown, tone: 'in' },
  withdrawal: { title: 'Withdrawal', icon: ArrowUpRight, tone: 'out' }, buy: { title: 'Crypto purchase', icon: Plus, tone: 'out' },
  reversal: { title: 'Refund', icon: ArrowUUpLeft, tone: 'rev' }, fee: { title: 'Fee', icon: Receipt, tone: 'out' },
};
export const metaOf = (type: string) => META[type] ?? { title: 'Transaction', icon: Receipt, tone: 'out' };
export const visible = (e: Entry) => txOf(e).type !== 'rebalance';

export function ActivityRow({ e, onOpen, selected }: { e: Entry; onOpen?: (id: number) => void; selected?: boolean }) {
  const tx = txOf(e); const m = metaOf(tx.type); const I = m.icon;
  return (
    <button className={`item ${selected ? 'sel' : ''}`} onClick={() => onOpen?.(e.id)} aria-label={`${m.title}, ${fmtSigned(e.amount)}. Open details`}>
      <span className={`ic ${m.tone}`}><I size={24} weight="bold" /></span>
      <div><div className="t">{m.title}</div><div className="s">{timeAgo(e.created_at)}</div></div>
      <div className="r"><b className={tx.status === 'failed' ? 'mut' : e.amount >= 0 ? 'pos' : ''} style={tx.status === 'failed' ? { textDecoration: 'line-through' } : undefined}>{fmtSigned(e.amount)}</b>
        {tx.status === 'pending' && <span className="chip">Pending</span>}{tx.status === 'failed' && <span className="chip bad">Failed</span>}</div>
    </button>
  );
}
