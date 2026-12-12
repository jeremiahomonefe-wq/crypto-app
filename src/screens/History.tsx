import { useCallback, useEffect, useRef, useState } from 'react';
import { Receipt, CaretDown, Funnel } from '@phosphor-icons/react';
import { api, ok, dayLabel } from '../lib/api';
import { Btn, Header, Sheet, Skeleton, useWide } from '../lib/ui';
import { ActivityRow, visible, type Entry } from './parts';
import type { HistoryFilter } from './nav';
import TxDetail from './TxDetail';

const TYPES: [string, string[] | undefined][] = [['All', undefined], ['Deposits', ['deposit']], ['Withdrawals', ['withdrawal']], ['Crypto sold', ['sell']], ['Crypto purchases', ['buy']], ['Refunds', ['reversal']], ['Rewards', ['reward']]];
export default function History({ refreshKey, initialId, initialFilter, onClear }: { refreshKey: number; initialId?: number | null; initialFilter?: HistoryFilter; onClear?: () => void }) {
  const wide = useWide(); const [rows, setRows] = useState<Entry[]>([]); const [loading, setLoading] = useState(true); const [more, setMore] = useState(false); const [busy, setBusy] = useState(false);
  const [sel, setSel] = useState<number | null>(initialId ?? null); const [f, setF] = useState<HistoryFilter>(initialFilter ?? {}); const [menu, setMenu] = useState(false); const [sheet, setSheet] = useState(false); const [draft, setDraft] = useState<HistoryFilter>({});
  const fRef = useRef(f); fRef.current = f;
  const load = useCallback(async (before?: number) => {
    const r = await api.call('/api/wallet/overview', { ...fRef.current, ...(before ? { before } : {}) });
    if (ok(r)) { setRows((p) => (before ? [...p, ...r.data.entries] : r.data.entries)); setMore(r.data.entries.length === 20); }
    setLoading(false); setBusy(false);
  }, []);
  useEffect(() => { setLoading(true); load(); }, [refreshKey, f, load]);
  const list = rows.filter(visible);
  useEffect(() => { if (wide && sel === null && list[0]) setSel(list[0].id); }, [wide, list.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const typeLabel = TYPES.find(([, t]) => (t ?? []).join() === (f.types ?? []).join())?.[0] ?? 'Custom';
  const extra = !!(f.status || f.from || f.to);
  if (!wide && sel !== null) return <><Header title="Transaction details" onBack={() => { setSel(null); onClear?.(); }} /><TxDetail id={sel} /></>;

  let last = '';
  const listEl = (<>
    {loading ? [0, 1, 2, 3, 4].map((i) => <Skeleton key={i} h={64} />) : list.length === 0
      ? <div className="empty"><div className="ic"><Receipt size={30} weight="duotone" /></div><b>No transactions found</b>{typeLabel !== 'All' || extra ? 'Try a different filter.' : 'Your deposits, trades and withdrawals will show up here.'}</div>
      : list.map((e) => { const day = dayLabel(e.created_at); const head = day !== last ? <div className="day" key={`d${e.id}`}>{day}</div> : null; last = day; return [head, <ActivityRow key={e.id} e={e} selected={e.id === sel} onOpen={setSel} />]; })}
    {more && <Btn variant="soft" busy={busy} onClick={() => { setBusy(true); load(rows[rows.length - 1].id); }}>Load more</Btn>}
  </>);
  return (<>
    <h1 className="page-h">Transaction history</h1>
    <div className="filter-bar" style={{ position: 'relative' }}>
      <button className={`pillb ${typeLabel !== 'All' ? 'on' : ''}`} onClick={() => setMenu(!menu)} aria-haspopup="listbox" aria-expanded={menu}>{typeLabel}<CaretDown size={14} weight="bold" /></button>
      {menu && (<div className="menu" role="listbox" onMouseLeave={() => setMenu(false)}>{TYPES.map(([label, t]) => <button key={label} role="option" className={label === typeLabel ? 'on' : ''} onClick={() => { setF({ ...f, types: t }); setMenu(false); setSel(null); }}>{label}</button>)}</div>)}
      <button className={`pillb ${extra ? 'on' : ''}`} style={{ marginLeft: 'auto' }} onClick={() => { setDraft({ status: f.status, from: f.from, to: f.to }); setSheet(true); }}><Funnel size={16} weight="fill" />Filter</button>
    </div>
    <div className="md"><div>{listEl}</div>{wide && <div className="md-pane">{sel !== null ? <TxDetail id={sel} /> : <div className="empty">Select a transaction to see its details.</div>}</div>}</div>
    {sheet && (<Sheet onClose={() => setSheet(false)}><h3>Filter</h3><p className="sub">Narrow down your transactions</p>
      <div className="sect" style={{ marginTop: 0 }}>Status</div>
      <div className="segc">{[['Any', undefined], ['Completed', 'completed'], ['Pending', 'pending'], ['Failed', 'failed']].map(([l, v]) => <button key={l as string} className={draft.status === v ? 'on' : ''} onClick={() => setDraft({ ...draft, status: v as string | undefined })}>{l}</button>)}</div>
      <div className="sect">Date range</div>
      <div className="two-btn"><input className="input" style={{ fontSize: 16 }} type="date" aria-label="From date" value={draft.from ?? ''} max={draft.to} onChange={(e) => setDraft({ ...draft, from: e.target.value || undefined })} /><input className="input" style={{ fontSize: 16 }} type="date" aria-label="To date" value={draft.to ?? ''} min={draft.from} onChange={(e) => setDraft({ ...draft, to: e.target.value || undefined })} /></div>
      <div className="spacer" /><Btn onClick={() => { setF({ types: f.types, ...draft }); setSheet(false); setSel(null); }}>Apply filter</Btn>
      <Btn variant="ghost" onClick={() => { setF({ types: f.types }); setSheet(false); setSel(null); }}>Reset</Btn></Sheet>)}
  </>);
}
