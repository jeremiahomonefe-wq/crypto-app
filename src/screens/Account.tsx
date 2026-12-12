import { useEffect, useState } from 'react';
import { SealCheck, LockKey, Bank, CurrencyCircleDollar, SignOut, CaretRight, IdentificationCard, Clock } from '@phosphor-icons/react';
import { api, ok, errText, hoursUntil } from '../lib/api';
import { Btn, CopyBtn, Note, Sheet, Skeleton } from '../lib/ui';
import PinSetup from './PinSetup';

type Kyc = { name: string; bvnLast4: string; virtualAccount: { accountNumber: string; bankName: string } | null };
export default function Account() {
  const [k, setK] = useState<Kyc | null>(null); const [banks, setBanks] = useState<any[]>([]); const [addrs, setAddrs] = useState<any[]>([]); const [pin, setPin] = useState(false); const [pw, setPw] = useState(false); const [cur, setCur] = useState(''); const [nxt, setNxt] = useState(''); const [pwErr, setPwErr] = useState(''); const [pwOk, setPwOk] = useState(false); const [busy, setBusy] = useState(false);
  useEffect(() => { (async () => {
    const [a, b, c] = await Promise.all([api.call('/api/kyc/status'), api.call('/api/withdraw/destinations'), api.call('/api/buy/destinations')]);
    if (ok(a)) setK(a.data); if (ok(b)) setBanks(b.data.destinations); if (ok(c)) setAddrs(c.data.destinations);
  })(); }, []);
  if (pin) return <PinSetup changing onDone={() => setPin(false)} onClose={() => setPin(false)} />;
  const status = (iso: string) => (hoursUntil(iso) > 0 ? <span className="chip"><Clock size={11} weight="bold" style={{ verticalAlign: -1 }} /> {hoursUntil(iso)}h</span> : null);
  return (<>
    <h1 style={{ fontSize: 30, letterSpacing: -.8, margin: '8px 0 18px' }}>Account</h1>
    {!k ? <Skeleton h={110} /> : (
      <div className="card row" style={{ gap: 16 }}>
        <div className="avatar" style={{ width: 64, height: 64, fontWeight: 800, fontSize: 24 }}>{k.name?.[0] ?? '·'}</div>
        <div><div style={{ fontSize: 20, fontWeight: 700 }}>{k.name}</div>
          <div className="row pos" style={{ gap: 6, fontWeight: 600, fontSize: 15 }}><SealCheck size={18} weight="fill" /> Identity verified</div>
          <div className="mut" style={{ fontSize: 14, marginTop: 2 }}>BVN •••••••{k.bvnLast4}</div></div>
      </div>)}
    {k?.virtualAccount && (<div className="card"><div className="kv"><span>Naira account</span><CopyBtn text={k.virtualAccount.accountNumber} /></div>
      <div className="big-num">{k.virtualAccount.accountNumber}</div><div className="mut">{k.virtualAccount.bankName}</div></div>)}

    <button className="item" onClick={() => setPin(true)}><span className="ic"><LockKey size={24} weight="duotone" /></span><div><div className="t">Change PIN</div><div className="s">Approves withdrawals and purchases</div></div><CaretRight className="mut" style={{ marginLeft: 'auto' }} /></button>

    <button className="item" onClick={() => { setPw(true); setPwErr(''); setPwOk(false); setCur(''); setNxt(''); }}><span className="ic"><LockKey size={24} weight="duotone" /></span><div><div className="t">Change password</div><div className="s">You will be signed out on other devices</div></div><CaretRight className="mut" style={{ marginLeft: 'auto' }} /></button>

    <div className="sec-h" style={{ marginTop: 18 }}>Saved payout accounts</div>
    {banks.length === 0 ? <p className="mut">None yet. Add one from Withdraw.</p> : banks.map((b) => (
      <div className="item" key={b.id}><span className="ic"><Bank size={24} weight="duotone" /></span><div><div className="t">{b.bankName}</div><div className="s">{b.accountName} · ••{b.accountLast4}</div></div><div className="r">{status(b.usableAt)}</div></div>))}
    <div className="sec-h" style={{ marginTop: 18 }}>Saved crypto addresses</div>
    {addrs.length === 0 ? <p className="mut">None yet. Add one when you buy.</p> : addrs.map((a) => (
      <div className="item" key={a.id}><span className="ic"><CurrencyCircleDollar size={24} weight="duotone" /></span><div><div className="t">{a.token} · {a.network}</div><div className="s">{a.addressHint}</div></div><div className="r">{status(a.usableAt)}</div></div>))}

    <button className="item" style={{ marginTop: 14 }} onClick={async () => { await api.call('/api/auth/logout'); location.reload(); }}><span className="ic"><SignOut size={24} weight="duotone" /></span><div className="t">Sign out</div></button>
    {pw && (<Sheet onClose={() => setPw(false)}><h3>Change password</h3><p className="sub">Use 10+ characters you do not use elsewhere</p>
      {pwOk ? <Note kind="info">Password updated. Other devices were signed out.</Note> : (<>
        <input className="input" style={{ fontSize: 17, marginBottom: 12 }} type="password" autoComplete="current-password" placeholder="Current password" value={cur} onChange={(e) => setCur(e.target.value)} />
        <input className="input" style={{ fontSize: 17, marginBottom: 14 }} type="password" autoComplete="new-password" placeholder="New password" value={nxt} onChange={(e) => setNxt(e.target.value)} />
        {pwErr && <Note kind="bad">{pwErr}</Note>}
        <Btn busy={busy} disabled={!cur || nxt.length < 10} onClick={async () => { setBusy(true); const r = await api.call('/api/auth/password/change', { current: cur, next: nxt }); setBusy(false); ok(r) ? setPwOk(true) : setPwErr(errText(r.data?.error)); }}>Update password</Btn></>)}</Sheet>)}
    <p className="center mut" style={{ fontSize: 13, marginTop: 18 }}><IdentificationCard size={14} style={{ verticalAlign: -2 }} /> Your data is encrypted in transit and at rest.</p>
  </>);
}
