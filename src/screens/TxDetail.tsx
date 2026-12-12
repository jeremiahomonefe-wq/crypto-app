import { useEffect, useState } from 'react';
import { ArrowSquareOut, CheckCircle, Clock, XCircle, WarningCircle } from '@phosphor-icons/react';
import { api, ok, fmtSigned } from '../lib/api';
import { AssetIcon, CopyBtn, Skeleton, Note } from '../lib/ui';
import { metaOf } from './parts';

type Row = { label: string; value: string; mono?: boolean; copy?: boolean };
export default function TxDetail({ id }: { id: number }) {
  const [d, setD] = useState<any>(null); const [bad, setBad] = useState(false);
  useEffect(() => { setD(null); setBad(false); api.call('/api/wallet/transaction', { id }).then((r) => (ok(r) ? setD(r.data) : setBad(true))); }, [id]);
  if (bad) return <Note kind="bad" icon={<WarningCircle size={22} weight="duotone" />}>We could not load this transaction.</Note>;
  if (!d) return <><Skeleton h={90} /><Skeleton h={220} /></>;
  const m = metaOf(d.type); const I = m.icon;
  const st = d.status === 'completed' ? { c: 'ok', t: 'Completed', i: <CheckCircle size={16} weight="fill" /> } : d.status === 'failed' ? { c: 'bad', t: 'Failed', i: <XCircle size={16} weight="fill" /> } : { c: 'wait', t: 'Processing', i: <Clock size={16} weight="fill" /> };
  return (
    <div>
      <div className="hero">
        <div className={`ic ${m.tone}`}>{d.asset ? <AssetIcon symbol={d.asset.symbol} icon={d.asset.icon} size={68} /> : <I size={30} weight="bold" />}</div>
        <div className="t">{d.title}</div>
        <div className={`a ${d.status === 'failed' ? 'mut' : d.amountKobo >= 0 ? 'pos' : ''}`} style={d.status === 'failed' ? { textDecoration: 'line-through' } : undefined}>{fmtSigned(d.amountKobo)}</div>
        <span className={`sp ${st.c}`}>{st.i}{st.t}</span>
        <div className="d">{new Date(d.createdAt).toLocaleString('en-GB', { dateStyle: 'long', timeStyle: 'short' })}</div>
      </div>
      {d.note && <Note icon={<Clock size={22} weight="duotone" />}>{d.note}</Note>}
      <div className="card" style={{ marginBottom: 12 }}>
        {(d.rows as Row[]).map((r, i) => (
          <div className="kv" key={i}><span>{r.label}</span><span>{r.mono ? <span className="mono">{r.value}</span> : <b>{r.value}</b>}{r.copy && <CopyBtn text={r.value} label="" />}</span></div>
        ))}
      </div>
      {d.explorerUrl && <a className="link-btn" href={d.explorerUrl} target="_blank" rel="noopener noreferrer"><ArrowSquareOut size={20} weight="bold" />View on block explorer</a>}
    </div>
  );
}
