import { useCallback, useEffect, useState } from 'react';
import { Bank, CurrencyCircleDollar, Plus, Trash, Clock, WarningCircle } from '@phosphor-icons/react';
import { api, ok, errText, hoursUntil } from '../lib/api';
import { Btn, Header, Note, PinPrompt, Sheet, Skeleton } from '../lib/ui';
import { AddBank } from './Withdraw';

function AddAddress({ onClose, onAdded }: { onClose: () => void; onAdded: () => void }) {
  const [assets, setAssets] = useState<{ token: string; network: string }[]>([]); const [sel, setSel] = useState(0); const [addr, setAddr] = useState(''); const [pin, setPin] = useState(false); const [err, setErr] = useState('');
  useEffect(() => { api.call('/api/buy/assets').then((r) => ok(r) && setAssets(r.data.assets)); }, []);
  async function add(p: string): Promise<string | null> {
    const a = assets[sel]; const r = await api.call('/api/buy/destinations/add', { asset: `${a.token}:${a.network}`, address: await api.sealField(addr.trim(), 'address'), pin: await api.sealField(p, 'pin') });
    if (ok(r)) { onAdded(); return null; } if (r.data?.error === 'wrong_pin') return errText('wrong_pin');
    setPin(false); setErr(errText(r.data?.error)); return null;
  }
  if (pin) return <PinPrompt title="Add address" subtitle="Enter your PIN to save it" onSubmit={add} onClose={() => setPin(false)} />;
  return (<Sheet onClose={onClose}><h3>Add crypto address</h3><p className="sub">Double-check it. Crypto sends cannot be reversed.</p>
    <div className="chips">{assets.map((a, i) => <button key={i} className={`cchip ${i === sel ? 'on' : ''}`} onClick={() => setSel(i)}>{a.token} <span className="mut" style={{ fontWeight: 500 }}>{a.network}</span></button>)}</div>
    <input className="input" style={{ fontSize: 16 }} value={addr} onChange={(e) => setAddr(e.target.value)} placeholder="Paste address" autoCapitalize="off" autoCorrect="off" spellCheck={false} />
    <div className="spacer" />{err && <Note kind="bad" icon={<WarningCircle size={22} weight="duotone" />}>{err}</Note>}
    <Btn disabled={addr.trim().length < 20 || !assets.length} onClick={() => { setErr(''); setPin(true); }}>Continue</Btn></Sheet>);
}

export default function ManageAccounts({ onBack }: { onBack: () => void }) {
  const [banks, setBanks] = useState<any[] | null>(null); const [addrs, setAddrs] = useState<any[] | null>(null); const [add, setAdd] = useState<'bank' | 'addr' | null>(null);
  const [rm, setRm] = useState<{ kind: 'bank' | 'addr'; id: string; label: string } | null>(null); const [msg, setMsg] = useState('');
  const load = useCallback(async () => { const [b, a] = await Promise.all([api.call('/api/withdraw/destinations'), api.call('/api/buy/destinations')]); if (ok(b)) setBanks(b.data.destinations); if (ok(a)) setAddrs(a.data.destinations); }, []);
  useEffect(() => { load(); }, [load]);
  async function remove(p: string): Promise<string | null> {
    const r = await api.call(rm!.kind === 'bank' ? '/api/withdraw/destinations/remove' : '/api/buy/destinations/remove', { id: rm!.id, pin: await api.sealField(p, 'pin') });
    if (ok(r)) { setRm(null); setMsg('Removed.'); load(); return null; } if (r.data?.error === 'wrong_pin') return errText('wrong_pin');
    setRm(null); setMsg(errText(r.data?.error)); return null;
  }
  const wait = (iso: string) => hoursUntil(iso) > 0 ? <span className="chip"><Clock size={11} weight="bold" style={{ verticalAlign: -1 }} /> {hoursUntil(iso)}h</span> : null;
  return (<>
    <Header title="Manage accounts" onBack={onBack} />
    {msg && <Note kind="info">{msg}</Note>}
    <div className="sect" style={{ marginTop: 0 }}>Bank accounts</div>
    <div className="grp">{banks === null ? <Skeleton h={56} /> : banks.length === 0 ? <p className="mut" style={{ padding: '10px 0' }}>No bank accounts saved.</p> : banks.map((b) => (
      <div className="srow" key={b.id}><span className="ic"><Bank size={22} weight="duotone" /></span><div><div className="t">{b.bankName}</div><div className="s">{b.accountName} · ••{b.accountLast4}</div></div><span style={{ marginLeft: 'auto' }}>{wait(b.usableAt)}</span>
        <button aria-label={`Remove ${b.bankName}`} onClick={() => setRm({ kind: 'bank', id: b.id, label: b.bankName })} style={{ color: 'var(--neg)', padding: 6 }}><Trash size={20} /></button></div>))}</div>
    <Btn variant="soft" onClick={() => setAdd('bank')}><Plus size={20} weight="bold" />Add bank account</Btn>
    <div className="sect">Crypto addresses</div>
    <div className="grp">{addrs === null ? <Skeleton h={56} /> : addrs.length === 0 ? <p className="mut" style={{ padding: '10px 0' }}>No crypto addresses saved.</p> : addrs.map((a) => (
      <div className="srow" key={a.id}><span className="ic"><CurrencyCircleDollar size={22} weight="duotone" /></span><div><div className="t">{a.token} · {a.network}</div><div className="s">{a.addressHint}</div></div><span style={{ marginLeft: 'auto' }}>{wait(a.usableAt)}</span>
        <button aria-label={`Remove ${a.token} address`} onClick={() => setRm({ kind: 'addr', id: a.id, label: `${a.token} address` })} style={{ color: 'var(--neg)', padding: 6 }}><Trash size={20} /></button></div>))}</div>
    <Btn variant="soft" onClick={() => setAdd('addr')}><Plus size={20} weight="bold" />Add crypto address</Btn>
    <p className="mut-sm" style={{ marginTop: 16 }}>New accounts and addresses unlock 24 hours after you add them, to protect you. Removing one needs your PIN.</p>
    {add === 'bank' && <AddBank onClose={() => setAdd(null)} onAdded={() => { setAdd(null); load(); }} />}
    {add === 'addr' && <AddAddress onClose={() => setAdd(null)} onAdded={() => { setAdd(null); load(); }} />}
    {rm && <PinPrompt title="Remove" subtitle={`Remove ${rm.label}`} onSubmit={remove} onClose={() => setRm(null)} />}
  </>);
}
