import { useEffect, useState } from 'react';
import { Info } from '@phosphor-icons/react';
import { api, ok } from '../lib/api';
import { Btn, CopyBtn, Header, Note, Skeleton } from '../lib/ui';

export default function Deposit({ onClose }: { onClose: () => void }) {
  const [k, setK] = useState<any>(null); const [busy, setBusy] = useState(false); const [load, setLoad] = useState(true);
  const fetchIt = async () => { const r = await api.call('/api/kyc/status'); if (ok(r)) setK(r.data); setLoad(false); };
  useEffect(() => { fetchIt(); }, []);
  const [why, setWhy] = useState('');
  const [addr, setAddr] = useState({ line1: '', city: '', state: '', postalCode: '' });
  async function retry() { setBusy(true); setWhy(''); const r = await api.call('/api/kyc/provision', why === 'address_required' || why === 'bad_address' ? { address: addr } : {}); if (r.data?.reason) setWhy(r.data.reason); await fetchIt(); setBusy(false); }
  const va = k?.virtualAccount;
  return (<>
    <Header title="Deposit naira" onBack={onClose} />
    <p className="lead">Transfer naira from any bank app to your personal account below. It reflects here once the transfer is confirmed.</p>
    {load ? <Skeleton h={190} /> : va ? (
      <div className="card"><div className="kv"><span>Account number</span><CopyBtn text={va.accountNumber} /></div>
        <div className="big-num" style={{ margin: '4px 0 14px' }}>{va.accountNumber}</div>
        <div className="kv"><span>Bank</span><b>{va.bankName}</b></div><div className="kv"><span>Account name</span><b>{k.name}</b></div></div>
    ) : (<><Note kind="info" icon={<Info size={22} weight="duotone" />}>Your account number is still being set up.</Note>{(why === 'address_required' || why === 'bad_address') && ([['line1', 'Street address'], ['city', 'City'], ['state', 'State'], ['postalCode', 'Postal code']] as const).map(([key, label]) => (
      <div className="field" key={key}><label htmlFor={key}>{label}</label><input id={key} className="input" value={addr[key]} onChange={(e) => setAddr({ ...addr, [key]: e.target.value })} /></div>))}
      <Btn busy={busy} onClick={retry}>{why === 'address_required' || why === 'bad_address' ? 'Save address' : 'Check again'}</Btn>{why && <p className="mut">Reason: {why}</p>}</>)}
    {va && <Note kind="info" icon={<Info size={22} weight="duotone" />}>Only send naira from an account in your own name. Transfers from other people may be delayed or returned.</Note>}
  </>);
}