import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { MagnifyingGlass, Coins, WarningCircle, Info, CaretRight } from '@phosphor-icons/react';
import { api, ok, errText, fmtNgn, fmtUsd, fmtCrypto, timeAgo } from '../lib/api';
import { AssetIcon, Btn, CopyBtn, Header, Note, Skeleton, useWide } from '../lib/ui';

type Received = { deposits: number; cryptoTotal: number; usdTotal: number; ngnKobo: number };
type Asset = { id: string; identifier: string; name: string; symbol: string; network: string; icon?: string; minimumUsd: number; rateNgn?: number; confirmations?: number; received: Received };

function AssetRow({ a, selected, onOpen }: { a: Asset; selected: boolean; onOpen: (id: string) => void }) {
  const r = a.received;
  return (
    <button className={`item ${selected ? 'sel' : ''}`} onClick={() => onOpen(a.id)}>
      <AssetIcon symbol={a.symbol} icon={a.icon} />
      <div><div className="t">{a.name}</div><div className="s">{a.network}</div></div>
      <div className="r">{r.deposits > 0 ? <><b>{fmtCrypto(r.cryptoTotal)} {a.symbol}</b><span className="mut-sm">{fmtNgn(r.ngnKobo)}</span></> : <span className="mut-sm">No deposits yet</span>}</div>
    </button>
  );
}

function AssetDetail({ id, onOpenTx }: { id: string; onOpenTx: (entryId: number) => void }) {
  const [d, setD] = useState<any>(null); const [err, setErr] = useState(''); const [addr, setAddr] = useState<string | null>(null); const [qr, setQr] = useState(''); const [busy, setBusy] = useState(false);
  const show = async (address: string) => { setAddr(address); setQr(await QRCode.toDataURL(address, { margin: 1, width: 220, color: { dark: '#0d0d12', light: '#ffffff' } })); };
  useEffect(() => { setD(null); setErr(''); setAddr(null); api.call('/api/wallet/asset', { id }).then(async (r) => { if (!ok(r)) return setErr(errText(r.data?.error)); setD(r.data); if (r.data.address) await show(r.data.address); }); }, [id]);
  async function getAddress() {
    setBusy(true); setErr('');
    const r = await api.call('/api/wallet/deposit-address', { assetId: id }); setBusy(false);
    ok(r) ? show(r.data.address) : setErr(errText(r.data?.error));
  }
  if (err && !d) return <Note kind="bad" icon={<WarningCircle size={22} weight="duotone" />}>{err}</Note>;
  if (!d) return <><Skeleton h={70} /><Skeleton h={100} /><Skeleton h={260} /></>;
  const a: Asset = { ...d.asset, received: d.received }; const r = a.received;
  return (<div>
    <div className="asset-head"><AssetIcon symbol={a.symbol} icon={a.icon} size={64} /><div><h2>{a.name}</h2><p><span className="chip2">{a.network}</span>{a.rateNgn ? <span className="mut-sm">≈ {fmtNgn(a.rateNgn * 100)} per $1</span> : null}</p></div></div>
    <div className="stats">
      <div className="statc"><span>Total received</span><b>{fmtCrypto(r.cryptoTotal)} {a.symbol}</b><small>≈ {fmtUsd(r.usdTotal)}</small></div>
      <div className="statc"><span>Exchanged to naira</span><b>{fmtNgn(r.ngnKobo)}</b><small>Credited to your balance</small></div>
      <div className="statc"><span>Deposits</span><b>{r.deposits}</b><small>{r.deposits === 1 ? 'confirmed deposit' : 'confirmed deposits'}</small></div>
    </div>

    <div className="sec-h">Deposit address</div>
    {addr ? (<>
      <div className="qr"><img src={qr} width={200} height={200} alt={`${a.name} deposit address QR code`} /></div>
      <div className="addr">{addr}</div><div className="center"><CopyBtn text={addr} label="Copy address" /></div><div className="spacer" />
    </>) : (<><p className="lead" style={{ marginBottom: 14 }}>Get your own permanent {a.symbol} address. Anything you send there is converted to naira and added to your balance.</p>
      {err && <Note kind="bad" icon={<WarningCircle size={22} weight="duotone" />}>{err}</Note>}
      <Btn busy={busy} onClick={getAddress}>Get {a.symbol} deposit address</Btn><div className="spacer" /></>)}
    <Note icon={<WarningCircle size={22} weight="duotone" />}>Send only <b>{a.name}</b> on the <b>{a.network}</b> network. Other assets or networks may be lost or delayed.{a.minimumUsd > 0 && <> Deposits under <b>{fmtUsd(a.minimumUsd)}</b> are held for review.</>}</Note>
    {a.confirmations ? <Note kind="info" icon={<Info size={22} weight="duotone" />}>Your balance updates after {a.confirmations} network confirmation{a.confirmations === 1 ? '' : 's'}.</Note> : null}

    <div className="sec-h" style={{ marginTop: 20 }}>Recent deposits</div>
    {d.deposits.length === 0 ? <p className="mut">No confirmed deposits in {a.symbol} yet.</p> : d.deposits.map((x: any) => (
      <button className="item" key={x.entryId} onClick={() => onOpenTx(x.entryId)}>
        <span className="ic in"><CaretRight size={20} weight="bold" style={{ transform: 'rotate(90deg)' }} /></span>
        <div><div className="t">{x.crypto !== null ? `${fmtCrypto(x.crypto)} ${a.symbol}` : 'Deposit'}</div><div className="s">{timeAgo(x.createdAt)}</div></div>
        <div className="r"><b className="pos">+{fmtNgn(x.amountKobo)}</b></div></button>))}
  </div>);
}

export default function Assets({ onOpenTx }: { onOpenTx: (id: number) => void }) {
  const wide = useWide(); const [list, setList] = useState<Asset[] | null>(null); const [q, setQ] = useState(''); const [sel, setSel] = useState<string | null>(null); const [err, setErr] = useState('');
  useEffect(() => { api.call('/api/wallet/assets').then((r) => (ok(r) ? setList(r.data.assets) : setErr(errText(r.data?.error)))); }, []);
  const shown = (list ?? []).filter((a) => `${a.name} ${a.symbol} ${a.network}`.toLowerCase().includes(q.toLowerCase()));
  useEffect(() => { if (wide && !sel && list?.[0]) setSel(list[0].id); }, [wide, list]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!wide && sel) return <><Header title="Asset" onBack={() => setSel(null)} /><AssetDetail id={sel} onOpenTx={onOpenTx} /></>;
  return (<>
    <h1 className="page-h">Assets</h1>
    <p className="mut" style={{ margin: '-6px 0 16px' }}>Choose a crypto to see your totals and get its deposit address.</p>
    <div className="md"><div>
      <div className="search"><MagnifyingGlass size={20} /><input className="input" placeholder="Search assets" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search assets" /></div>
      {err ? <Note kind="bad" icon={<WarningCircle size={22} weight="duotone" />}>{err}</Note> : !list ? [0, 1, 2, 3, 4, 5].map((i) => <Skeleton key={i} h={64} />)
        : shown.length === 0 ? <div className="empty"><div className="ic"><Coins size={30} weight="duotone" /></div><b>No matches</b>Try another name or network.</div>
        : <div className="asset-list">{shown.map((a) => <AssetRow key={a.id} a={a} selected={a.id === sel} onOpen={setSel} />)}</div>}
    </div>{wide && <div className="md-pane">{sel ? <AssetDetail id={sel} onOpenTx={onOpenTx} /> : <div className="empty">Select an asset to see its details.</div>}</div>}</div>
  </>);
}
