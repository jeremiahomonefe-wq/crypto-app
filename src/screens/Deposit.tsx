import { useState } from 'react';
import { api, ok, errText } from '../lib/api';
import { Btn, Header, Note } from '../lib/ui';

export default function Deposit({ onClose }: { onClose: () => void }) {
  const [amt, setAmt] = useState(''); const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  async function pay() {
    setBusy(true); setErr('');
    const r = await api.call('/api/deposit/checkout', { amountKobo: Math.round(Number(amt) * 100) });
    if (ok(r) && r.data.url) return window.location.assign(r.data.url);
    setBusy(false); setErr(errText(r.data?.error));
  }
  return (<>
    <Header title="Add money" onBack={onClose} />
    <p className="lead">Pay by bank transfer, card or USSD on Paystack’s secure page.</p>
    <div className="field"><label htmlFor="amt">Amount (₦)</label><input id="amt" className="input big" inputMode="decimal" placeholder="0" value={amt} onChange={(e) => setAmt(e.target.value.replace(/[^\d.]/g, ''))} /></div>
    {err && <Note kind="bad">{err}</Note>}
    <Btn busy={busy} disabled={!(Number(amt) >= 100)} onClick={pay}>Continue to payment</Btn>
  </>);
}
