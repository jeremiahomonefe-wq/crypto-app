import { useEffect, useRef, useState } from 'react';
import { Plus, Clock, WarningCircle, ShieldCheck } from '@phosphor-icons/react';
import { api, ok, errText, fmtNgn, fmtUsd, hoursUntil, commas } from '../lib/api';
import { Btn, Field, Header, Note, PinPrompt, Sheet, Skeleton, TokenIcon } from '../lib/ui';
import { StatusView, PIN_RETRY } from './flows-shared';

type A = { token: string; network: string };
type Quote = { quoteId: string; usd: number; ngnKobo: number; rate: number; expiresAt: string; networkFeeUsd: number | null };
export default function Buy({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [assets, setAssets] = useState<A[] | null>(null); const [sel, setSel] = useState(0); const [usd, setUsd] = useState('');
  const [quote, setQuote] = useState<Quote | null>(null); const [dests, setDests] = useState<any[]>([]); const [dest, setDest] = useState('');
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(''); const [now, setNow] = useState(Date.now());
  const [pin, setPin] = useState<null | 'buy' | 'addr'>(null); const [adding, setAdding] = useState(false); const [newAddr, setNewAddr] = useState('');
  const [orderId, setOrderId] = useState(''); const key = useRef(crypto.randomUUID());

  const asset = assets?.[sel]; const assetKey = asset ? `${asset.token}:${asset.network}` : '';
  useEffect(() => { api.call('/api/buy/assets').then((r) => ok(r) && setAssets(r.data.assets)); }, []);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(t); }, []);
  const loadDests = async () => { const r = await api.call('/api/buy/destinations'); if (ok(r)) { setDests(r.data.destinations); } };
  useEffect(() => { if (quote) loadDests(); }, [quote?.quoteId]); // eslint-disable-line react-hooks/exhaustive-deps

  async function getQuote() {
    setBusy(true); setErr(''); const r = await api.call('/api/buy/quote', { asset: assetKey, usd: Number(usd) }); setBusy(false);
    if (!ok(r)) return setErr(errText(r.data?.error)); setQuote(r.data); key.current = crypto.randomUUID();
  }
  const matching = dests.filter((d) => asset && d.token === asset.token && d.network === asset.network);
  const usable = matching.filter((d) => hoursUntil(d.usableAt) === 0);
  useEffect(() => { if (!dest && usable[0]) setDest(usable[0].id); }, [dests]); // eslint-disable-line react-hooks/exhaustive-deps
  const secs = quote ? Math.max(0, Math.round((new Date(quote.expiresAt).getTime() - now) / 1000)) : 0;

  async function addAddress(p: string): Promise<string | null> {
    const r = await api.call('/api/buy/destinations/add', { asset: assetKey, address: await api.sealField(newAddr.trim(), 'address'), pin: await api.sealField(p, 'pin') });
    if (!ok(r)) { if (PIN_RETRY.has(r.data?.error)) return errText(r.data.error); setPin(null); setErr(errText(r.data?.error)); return null; }
    setPin(null); setAdding(false); setNewAddr(''); await loadDests(); return null;
  }
  async function execute(p: string): Promise<string | null> {
    const r = await api.call('/api/buy/execute', { quoteId: quote!.quoteId, destinationId: dest, key: key.current, pin: await api.sealField(p, 'pin') });
    if (ok(r)) { setPin(null); setOrderId(r.data.id); return null; }
    if (PIN_RETRY.has(r.data?.error)) return errText(r.data.error);
    setPin(null); setErr(errText(r.data?.error)); return null;
  }

  if (orderId) return (<StatusView path="/api/buy/status" id={orderId} onDone={onDone} copy={{
    wait: ['Sending your crypto', 'This usually takes a few minutes. You can leave this screen. We will keep it in Activity.'],
    done: ['Crypto sent', `${fmtUsd(quote!.usd)} of ${asset?.token} is on its way to your wallet.`], fail: ['Purchase failed', 'Your naira was refunded to your balance.'] }} />);

  return (<>
    <Header title="Buy crypto" onBack={onClose} />
    {!assets ? <Skeleton h={50} /> : !quote ? (<>
      <div className="chips">{assets.map((x, i) => (<button key={i} className={`cchip ${i === sel ? 'on' : ''}`} onClick={() => setSel(i)}><TokenIcon symbol={x.token} size={24} />{x.token} <span className="mut" style={{ fontWeight: 500 }}>{x.network}</span></button>))}</div>
      <Field label="How much do you want to buy?"><input className="input big" inputMode="decimal" value={usd ? `$${commas(usd)}` : ''} placeholder="$0" onChange={(e) => setUsd(e.target.value.replace(/[^0-9.]/g, '').replace(/(\..*)\./g, '$1').replace(/^(\d*\.\d{0,2}).*/, '$1'))} /></Field>
      <div className="chips">{[10, 25, 50, 100].map((v) => <button key={v} className="cchip" onClick={() => setUsd(String(v))}>${v}</button>)}</div>
      {err && <Note kind="bad" icon={<WarningCircle size={22} weight="duotone" />}>{err}</Note>}
      <Btn busy={busy} disabled={!(Number(usd) > 0)} onClick={getQuote}>Get price</Btn>
    </>) : (<>
      <div className="card">
        <div className="kv"><span>You pay</span><b style={{ fontSize: 22 }}>{fmtNgn(quote.ngnKobo)}</b></div>
        <div className="kv"><span>You buy</span><b>{fmtUsd(quote.usd)} {asset?.token}</b></div>
        <div className="kv"><span>Rate</span><b>{fmtNgn(quote.rate * 100)} / $1</b></div>
        {quote.networkFeeUsd != null && <div className="kv"><span>Network fee (deducted)</span><b>~{fmtUsd(quote.networkFeeUsd)}</b></div>}
        <div className="kv"><span>Price locked for</span><b className={secs < 10 ? 'neg' : ''}><Clock size={15} weight="bold" style={{ verticalAlign: -2 }} /> {secs}s</b></div>
      </div>
      <Field label={`Send to your ${asset?.token} (${asset?.network}) address`}><div />
        {matching.length === 0 && <p className="mut" style={{ margin: '0 0 10px' }}>Add an address to receive your crypto.</p>}
        {matching.map((d) => { const wait = hoursUntil(d.usableAt); return (
          <button key={d.id} className="item" disabled={wait > 0} onClick={() => setDest(d.id)} style={{ opacity: wait ? .55 : 1, borderBottom: '1px solid var(--line)' }}>
            <TokenIcon symbol={d.token} size={40} /><div><div className="t" style={{ fontSize: 16 }}>{d.addressHint}</div><div className="s">{wait ? `Available in ${wait}h` : 'Ready'}</div></div>
            <span className="r" style={{ width: 22, height: 22, borderRadius: '50%', border: `2px solid ${dest === d.id ? 'var(--brand)' : 'var(--line)'}`, background: dest === d.id ? 'var(--brand)' : 'var(--card)', boxShadow: dest === d.id ? 'inset 0 0 0 4px var(--card)' : 'none' }} /></button>); })}
        <button className="copy" style={{ marginTop: 12 }} onClick={() => setAdding(true)}><Plus size={16} weight="bold" /> Add address</button>
      </Field>
      {matching.length > 0 && usable.length === 0 && <Note icon={<ShieldCheck size={22} weight="duotone" />}>For your safety, new addresses unlock 24 hours after you add them.</Note>}
      {err && <Note kind="bad" icon={<WarningCircle size={22} weight="duotone" />}>{err}</Note>}
      {secs === 0 ? <Btn onClick={getQuote} busy={busy}>Price expired. Refresh</Btn> : <Btn disabled={!dest || !usable.some((d) => d.id === dest)} onClick={() => { setErr(''); setPin('buy'); }}>Confirm purchase</Btn>}
      <Btn variant="ghost" onClick={() => { setQuote(null); setErr(''); }}>Change amount</Btn>
    </>)}

    {adding && !pin && (<Sheet onClose={() => setAdding(false)}><h3>Add {asset?.token} address</h3><p className="sub">Network: {asset?.network}. Double-check it. Crypto sends cannot be reversed.</p>
      <input className="input" style={{ fontSize: 16 }} value={newAddr} onChange={(e) => setNewAddr(e.target.value)} placeholder="Paste address" autoCapitalize="off" autoCorrect="off" spellCheck={false} />
      <div className="spacer" /><Btn disabled={newAddr.trim().length < 20} onClick={() => setPin('addr')}>Continue</Btn></Sheet>)}
    {pin === 'buy' && <PinPrompt title="Confirm purchase" subtitle={`Pay ${fmtNgn(quote!.ngnKobo)}`} onSubmit={execute} onClose={() => setPin(null)} />}
    {pin === 'addr' && <PinPrompt title="Add address" subtitle="Enter your PIN to save it" onSubmit={addAddress} onClose={() => setPin(null)} />}
  </>);
}
