import { useEffect, useRef, useState } from 'react';
import { Plus, Bank, WarningCircle, ShieldCheck, MagnifyingGlass } from '@phosphor-icons/react';
import { api, ok, errText, fmtNgn, hoursUntil, commas } from '../lib/api';
import { Btn, Field, Header, Note, PinPrompt, Sheet, Skeleton } from '../lib/ui';
import { StatusView, PIN_RETRY } from './flows-shared';

type Bank = { code: string; name: string };
export function AddBank({ onClose, onAdded }: { onClose: () => void; onAdded: () => void }) {
  const [banks, setBanks] = useState<Bank[]>([]); const [q, setQ] = useState(''); const [bank, setBank] = useState<Bank | null>(null); const [acct, setAcct] = useState('');
  const [pin, setPin] = useState(false); const [err, setErr] = useState('');
  useEffect(() => { api.call('/api/withdraw/banks').then((r) => ok(r) && setBanks(r.data.banks)); }, []);
  async function add(p: string): Promise<string | null> {
    const r = await api.call('/api/withdraw/destinations/add', { bankCode: bank!.code, accountNumber: await api.sealField(acct, 'account'), pin: await api.sealField(p, 'pin') });
    if (ok(r)) { onAdded(); return null; }
    if (PIN_RETRY.has(r.data?.error)) return errText(r.data.error);
    setPin(false); setErr(errText(r.data?.error)); return null;
  }
  if (pin) return <PinPrompt title="Add account" subtitle="Enter your PIN to verify and save" onSubmit={add} onClose={() => setPin(false)} />;
  return (<Sheet onClose={onClose}>
    {!bank ? (<><h3>Choose your bank</h3><div style={{ position: 'relative', margin: '14px 0' }}><MagnifyingGlass size={20} style={{ position: 'absolute', left: 16, top: 19 }} className="mut" /><input className="input" style={{ paddingLeft: 46, fontSize: 17 }} placeholder="Search banks" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      {banks.length === 0 && <Skeleton h={48} />}
      {banks.filter((b) => b.name.toLowerCase().includes(q.toLowerCase())).map((b) => (<button key={b.code} className="item" style={{ padding: '12px 0' }} onClick={() => setBank(b)}><span className="ic" style={{ width: 42, height: 42 }}><Bank size={20} weight="duotone" /></span><div className="t" style={{ fontSize: 17 }}>{b.name}</div></button>))}</>
    ) : (<><h3>{bank.name}</h3><p className="sub">Enter your 10-digit account number</p>
      <input className="input big" style={{ fontSize: 28, letterSpacing: 2 }} inputMode="numeric" maxLength={10} value={acct} onChange={(e) => setAcct(e.target.value.replace(/\D/g, ''))} placeholder="0000000000" autoComplete="off" />
      <div className="spacer" />{err && <Note kind="bad" icon={<WarningCircle size={22} weight="duotone" />}>{err}</Note>}
      <Note kind="info" icon={<ShieldCheck size={22} weight="duotone" />}>The account name must match your verified name. New accounts unlock after 24 hours.</Note>
      <Btn disabled={acct.length !== 10} onClick={() => { setErr(''); setPin(true); }}>Verify account</Btn><Btn variant="ghost" onClick={() => setBank(null)}>Change bank</Btn></>)}
  </Sheet>);
}

export default function Withdraw({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [dests, setDests] = useState<any[] | null>(null); const [dest, setDest] = useState(''); const [amt, setAmt] = useState(''); const [bal, setBal] = useState(0);
  const [adding, setAdding] = useState(false); const [pin, setPin] = useState(false); const [err, setErr] = useState(''); const [orderId, setOrderId] = useState(''); const key = useRef(crypto.randomUUID());
  const load = async () => { const [d, o] = await Promise.all([api.call('/api/withdraw/destinations'), api.call('/api/wallet/overview')]); if (ok(d)) setDests(d.data.destinations); if (ok(o)) setBal(o.data.balanceKobo); };
  useEffect(() => { load(); }, []);
  useEffect(() => { if (!dest && dests) { const u = dests.find((d) => hoursUntil(d.usableAt) === 0); if (u) setDest(u.id); } }, [dests]); // eslint-disable-line react-hooks/exhaustive-deps
  const kobo = Math.round(Number(amt) * 100); const usable = dests?.some((d) => d.id === dest && hoursUntil(d.usableAt) === 0);

  async function go(p: string): Promise<string | null> {
    const r = await api.call('/api/withdraw/request', { destinationId: dest, amountKobo: kobo, key: key.current, pin: await api.sealField(p, 'pin') });
    if (ok(r)) { setPin(false); setOrderId(r.data.id); return null; }
    if (PIN_RETRY.has(r.data?.error)) return errText(r.data.error);
    setPin(false); setErr(errText(r.data?.error)); return null;
  }
  if (orderId) return (<StatusView path="/api/withdraw/status" id={orderId} onDone={onDone} copy={{
    wait: ['Sending to your bank', 'Bank transfers usually arrive within minutes. You can leave this screen.'],
    done: ['Money sent', `${fmtNgn(kobo)} is on its way to your bank account.`], fail: ['Withdrawal failed', 'Your naira was returned to your balance.'] }} />);

  return (<>
    <Header title="Withdraw" onBack={onClose} />
    {!dests ? <Skeleton h={80} /> : (<>
      <Field label="Amount"><input className="input big" inputMode="decimal" value={amt ? `₦${commas(amt)}` : ''} placeholder="₦0" onChange={(e) => setAmt(e.target.value.replace(/[^0-9.]/g, '').replace(/(\..*)\./g, '$1').replace(/^(\d*\.\d{0,2}).*/, '$1'))} />
        <div className="row" style={{ justifyContent: 'space-between', marginTop: 10 }}><span className="mut">Available {fmtNgn(bal)}</span><button className="link" onClick={() => setAmt(String(bal / 100))}>Max</button></div></Field>
      <Field label="To"><div />
        {dests.length === 0 && <p className="mut" style={{ margin: '0 0 10px' }}>Add a bank account to withdraw to.</p>}
        {dests.map((d) => { const wait = hoursUntil(d.usableAt); return (
          <button key={d.id} className="item" disabled={wait > 0} onClick={() => setDest(d.id)} style={{ opacity: wait ? .55 : 1, borderBottom: '1px solid var(--line)' }}>
            <span className="ic" style={{ width: 44, height: 44 }}><Bank size={22} weight="duotone" /></span><div><div className="t" style={{ fontSize: 16 }}>{d.bankName} ••{d.accountLast4}</div><div className="s">{d.accountName}{wait ? ` · available in ${wait}h` : ''}</div></div>
            <span className="r" style={{ width: 22, height: 22, borderRadius: '50%', border: `2px solid ${dest === d.id ? 'var(--brand)' : 'var(--line)'}`, background: dest === d.id ? 'var(--brand)' : 'var(--card)', boxShadow: dest === d.id ? 'inset 0 0 0 4px var(--card)' : 'none' }} /></button>); })}
        <button className="copy" style={{ marginTop: 12 }} onClick={() => setAdding(true)}><Plus size={16} weight="bold" /> Add bank account</button></Field>
      {err && <Note kind="bad" icon={<WarningCircle size={22} weight="duotone" />}>{err}</Note>}
      <Btn disabled={!usable || kobo < 100 || kobo > bal} onClick={() => { setErr(''); setPin(true); }}>{kobo > bal ? 'Amount is above your balance' : 'Withdraw'}</Btn>
    </>)}
    {adding && <AddBank onClose={() => setAdding(false)} onAdded={() => { setAdding(false); load(); }} />}
    {pin && <PinPrompt title="Confirm withdrawal" subtitle={`Send ${fmtNgn(kobo)}`} onSubmit={go} onClose={() => setPin(false)} />}
  </>);
}
