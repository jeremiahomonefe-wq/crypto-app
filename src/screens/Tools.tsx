import { useEffect, useRef, useState } from 'react';
import { Calculator, ArrowsDownUp, Bell, BellSlash, Trash, TrendUp, TrendDown, WarningCircle, CheckCircle } from '@phosphor-icons/react';
import { api, ok, errText, fmtNgn, fmtUsd, fmtCrypto } from '../lib/api';
import { AssetIcon, Btn, Field, Header, Note, Sheet, Skeleton } from '../lib/ui';

type A = { id: string; name: string; symbol: string; network: string; icon?: string };
const useAssets = () => { const [a, setA] = useState<A[] | null>(null); useEffect(() => { api.call('/api/wallet/assets').then((r) => ok(r) && setA(r.data.assets)); }, []); return a; };

export function Converter({ onBack }: { onBack: () => void }) {
  const assets = useAssets(); const [id, setId] = useState(''); const [from, setFrom] = useState<'usd' | 'ngn' | 'coin'>('usd'); const [amt, setAmt] = useState('100');
  const [res, setRes] = useState<any>(null); const [err, setErr] = useState(''); const seq = useRef(0);
  useEffect(() => { if (assets?.length && !id) setId(assets[0].id); }, [assets, id]);
  useEffect(() => {
    const n = Number(amt); if (!id || !(n > 0)) { setRes(null); return; }
    const my = ++seq.current; const t = setTimeout(async () => {
      const r = await api.call('/api/tools/convert', { assetId: id, amount: n, from });
      if (my !== seq.current) return; setErr(''); ok(r) ? setRes(r.data) : (setRes(null), setErr(errText(r.data?.error)));
    }, 350);
    return () => clearTimeout(t);
  }, [id, amt, from]);
  const a = assets?.find((x) => x.id === id);
  return (<>
    <Header title="Crypto converter" onBack={onBack} />
    <p className="lead">See what a crypto amount is worth in dollars and naira at today's sell rate.</p>
    {!assets ? <Skeleton h={58} /> : (<Field label="Asset"><select className="input" value={id} onChange={(e) => setId(e.target.value)} aria-label="Asset">{assets.map((x) => <option key={x.id} value={x.id}>{x.name} · {x.network}</option>)}</select></Field>)}
    <div className="segc">{([['usd', 'USD'], ['ngn', 'NGN'], ['coin', a?.symbol ?? 'Coin']] as const).map(([k, l]) => <button key={k} className={from === k ? 'on' : ''} onClick={() => setFrom(k)}>{l}</button>)}</div>
    <Field label="Amount"><input className="input big" inputMode="decimal" value={amt} onChange={(e) => setAmt(e.target.value.replace(/[^0-9.]/g, '').replace(/(\..*)\./g, '$1'))} /></Field>
    {err && <Note kind="bad" icon={<WarningCircle size={22} weight="duotone" />}>{err}</Note>}
    {res && a && (<div className="card"><div className="row" style={{ gap: 12, marginBottom: 8 }}><AssetIcon symbol={a.symbol} icon={a.icon} size={40} /><b>{a.name}</b></div>
      <div className="kv"><span>{a.symbol}</span><b>{fmtCrypto(res.coin)}</b></div><div className="kv"><span>US dollars</span><b>{fmtUsd(res.usd)}</b></div><div className="kv"><span>Nigerian naira</span><b>{fmtNgn(res.ngn * 100)}</b></div>
      <div className="kv"><span>1 {a.symbol}</span><b>{fmtUsd(res.usdPerCoin)}</b></div><div className="kv"><span>Rate</span><b>{fmtNgn(res.ngnPerUsd * 100)} per $1</b></div></div>)}
    <Note kind="info" icon={<Calculator size={22} weight="duotone" />}>Indicative only. The final rate is fixed when your deposit is confirmed on the network.</Note>
  </>);
}

export function AlertSheet({ asset, onClose, onDone }: { asset: A; onClose: () => void; onDone: () => void }) {
  const [dir, setDir] = useState<'above' | 'below'>('above'); const [t, setT] = useState(''); const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  async function save() { setBusy(true); const r = await api.call('/api/tools/alerts/create', { assetId: asset.id, direction: dir, target: Number(t) }); setBusy(false); ok(r) ? onDone() : setErr(errText(r.data?.error)); }
  return (<Sheet onClose={onClose}><h3>Price alert</h3><p className="sub">{asset.name} · we'll notify you</p>
    <div className="segc"><button className={dir === 'above' ? 'on' : ''} onClick={() => setDir('above')}><TrendUp size={16} style={{ verticalAlign: -3 }} /> Rises above</button><button className={dir === 'below' ? 'on' : ''} onClick={() => setDir('below')}><TrendDown size={16} style={{ verticalAlign: -3 }} /> Falls below</button></div>
    <Field label="Target price (USD)"><input className="input big" inputMode="decimal" value={t} onChange={(e) => setT(e.target.value.replace(/[^0-9.]/g, '').replace(/(\..*)\./g, '$1'))} placeholder="$0" /></Field>
    {err && <Note kind="bad">{err}</Note>}<Btn busy={busy} disabled={!(Number(t) > 0)} onClick={save}><Bell size={20} weight="bold" />Set alert</Btn></Sheet>);
}

export function Insights({ onBack }: { onBack: () => void }) {
  const [rows, setRows] = useState<any[] | null>(null); const [err, setErr] = useState(''); const [al, setAl] = useState<A | null>(null); const [saved, setSaved] = useState(false);
  useEffect(() => { api.call('/api/tools/prices').then((r) => (ok(r) ? setRows(r.data.prices) : setErr(errText(r.data?.error)))); }, []);
  return (<>
    <Header title="Crypto insights" onBack={onBack} />
    <p className="lead">Live prices for every asset you can deposit. Tap one to set a price alert.</p>
    {saved && <Note kind="info" icon={<CheckCircle size={22} weight="duotone" />}>Alert saved. We'll notify you when it triggers.</Note>}
    {err ? <Note kind="bad" icon={<WarningCircle size={22} weight="duotone" />}>{err}</Note> : !rows ? [0, 1, 2, 3, 4].map((i) => <Skeleton key={i} h={60} />) : rows.map((p) => (
      <button key={p.id} className="price-row" style={{ width: '100%', textAlign: 'left' }} onClick={() => { setSaved(false); setAl(p); }}>
        <AssetIcon symbol={p.symbol} icon={p.icon} size={44} /><div><b style={{ fontSize: 16.5 }}>{p.name}</b><span className="mut-sm">{p.network}</span></div>
        <div className="r">{p.usd === null ? <span className="mut-sm">Unavailable</span> : <><b>{fmtUsd(p.usd)}</b><span className="mut-sm">{fmtNgn(p.ngn * 100)}</span>{p.change24h !== null && <span className={`chg ${p.change24h >= 0 ? 'up' : 'dn'}`} style={{ display: 'block' }}>{p.change24h >= 0 ? '▲' : '▼'} {Math.abs(p.change24h).toFixed(2)}%</span>}</>}</div></button>))}
    {al && <AlertSheet asset={al} onClose={() => setAl(null)} onDone={() => { setAl(null); setSaved(true); }} />}
  </>);
}

export function Alerts({ onBack }: { onBack: () => void }) {
  const assets = useAssets(); const [list, setList] = useState<any[] | null>(null); const [pick, setPick] = useState(false); const [sel, setSel] = useState<A | null>(null);
  const load = () => api.call('/api/tools/alerts/list').then((r) => ok(r) && setList(r.data.alerts)); useEffect(() => { load(); }, []);
  return (<>
    <Header title="Price alerts" onBack={onBack} />
    <p className="lead">Get a notification when a crypto reaches the price you choose. You can keep up to 10 active alerts.</p>
    <Btn onClick={() => setPick(true)}><Bell size={20} weight="bold" />New alert</Btn><div className="spacer" />
    {list === null ? <Skeleton h={60} /> : list.length === 0 ? <div className="empty"><div className="ic"><BellSlash size={30} weight="duotone" /></div><b>No alerts yet</b>Create one to track a price target.</div> : list.map((a) => (
      <div className="price-row" key={a.id}><span className="ic" style={{ width: 44, height: 44, borderRadius: '50%', display: 'grid', placeItems: 'center', background: a.triggered_at ? 'var(--pos-soft)' : 'var(--brand-soft)', color: a.triggered_at ? 'var(--pos)' : 'var(--brand)' }}>{a.direction === 'above' ? <TrendUp size={22} weight="bold" /> : <TrendDown size={22} weight="bold" />}</span>
        <div><b>{a.symbol} {a.direction === 'above' ? 'above' : 'below'} {fmtUsd(a.target_usd)}</b><span className="mut-sm">{a.triggered_at ? 'Triggered' : 'Waiting'}</span></div>
        <button className="r" aria-label="Delete alert" onClick={async () => { await api.call('/api/tools/alerts/delete', { id: a.id }); load(); }} style={{ color: 'var(--neg)' }}><Trash size={20} /></button></div>))}
    {pick && assets && (<Sheet onClose={() => setPick(false)}><h3>Choose an asset</h3><p className="sub">Which crypto do you want to track?</p>
      {assets.map((a) => <button key={a.id} className="item" style={{ padding: '10px 0' }} onClick={() => { setPick(false); setSel(a); }}><AssetIcon symbol={a.symbol} icon={a.icon} size={40} /><div><div className="t" style={{ fontSize: 16 }}>{a.name}</div><div className="s">{a.network}</div></div></button>)}</Sheet>)}
    {sel && <AlertSheet asset={sel} onClose={() => setSel(null)} onDone={() => { setSel(null); load(); }} />}
  </>);
}
