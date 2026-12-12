import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { WarningCircle, Info } from '@phosphor-icons/react';
import { api, ok, errText } from '../lib/api';
import { CopyBtn, Header, Note, Skeleton, TokenIcon } from '../lib/ui';

type A = { symbol: string; network: string };
export default function Sell({ onClose }: { onClose: () => void }) {
  const [assets, setAssets] = useState<A[] | null>(null); const [sel, setSel] = useState(0);
  const [addr, setAddr] = useState<string | null>(null); const [qr, setQr] = useState(''); const [err, setErr] = useState('');
  useEffect(() => { api.call('/api/wallet/assets').then((r) => ok(r) && setAssets(r.data.assets)); }, []);
  useEffect(() => {
    if (!assets?.length) return; let live = true; setAddr(null); setErr('');
    (async () => {
      const a = assets[sel]; const r = await api.call('/api/wallet/deposit-address', { asset: `${a.symbol}:${a.network}` });
      if (!live) return;
      if (!ok(r)) return setErr(errText(r.data?.error));
      setAddr(r.data.address); setQr(await QRCode.toDataURL(r.data.address, { margin: 1, width: 220, color: { dark: '#0d0d12', light: '#ffffff' } }));
    })();
    return () => { live = false; };
  }, [assets, sel]);
  const a = assets?.[sel];
  return (<>
    <Header title="Sell crypto" onBack={onClose} />
    <p className="lead">Send crypto to your personal address. We convert it to naira and credit your balance after the network confirms it.</p>
    {!assets ? <Skeleton h={50} /> : (<div className="chips">{assets.map((x, i) => (
      <button key={i} className={`cchip ${i === sel ? 'on' : ''}`} onClick={() => setSel(i)}><TokenIcon symbol={x.symbol} size={24} />{x.symbol} <span className="mut" style={{ fontWeight: 500 }}>{x.network}</span></button>))}</div>)}
    {err && <Note kind="bad" icon={<WarningCircle size={22} weight="duotone" />}>{err}</Note>}
    {!err && (addr ? (<>
      <div className="qr"><img src={qr} width={220} height={220} alt={`${a?.symbol} deposit address QR code`} /></div>
      <div className="addr">{addr}</div><div className="center"><CopyBtn text={addr} label="Copy address" /></div><div className="spacer" /><div className="spacer" />
      <Note icon={<WarningCircle size={22} weight="duotone" />}>Send only <b>{a?.symbol} on {a?.network}</b> to this address. Other assets or networks may be lost or delayed.</Note>
      <Note kind="info" icon={<Info size={22} weight="duotone" />}>This address is yours permanently, so you can reuse it. You are credited at the rate when your deposit is confirmed.</Note>
    </>) : assets && <Skeleton h={300} />)}
  </>);
}
