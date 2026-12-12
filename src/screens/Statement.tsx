import { useState } from 'react';
import { FileArrowDown, FilePdf, FileCsv, WarningCircle, CheckCircle } from '@phosphor-icons/react';
import { api, ok, errText, saveFile, dateInput } from '../lib/api';
import { Btn, Field, Header, Note, toast } from '../lib/ui';

const monthStart = (off: number) => { const d = new Date(Date.now() + 3_600_000); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + off, 1)).toISOString().slice(0, 10); };
const lastDay = (off: number) => new Date(new Date(Date.UTC(new Date(Date.now() + 3_600_000).getUTCFullYear(), new Date(Date.now() + 3_600_000).getUTCMonth() + off + 1, 1)).getTime() - 86_400_000).toISOString().slice(0, 10);
const PRESETS: [string, () => [string, string]][] = [['This month', () => [monthStart(0), dateInput()]], ['Last month', () => [monthStart(-1), lastDay(-1)]], ['Last 3 months', () => [dateInput(-90), dateInput()]], ['Custom', () => [dateInput(-30), dateInput()]]];

export default function Statement({ onBack }: { onBack: () => void }) {
  const [p, setP] = useState(0); const [[from, to], setR] = useState<[string, string]>(PRESETS[0][1]()); const [fmt, setFmt] = useState<'pdf' | 'csv'>('pdf');
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(''); const [done, setDone] = useState<{ n: number; file: string; trunc: boolean } | null>(null);
  const pick = (i: number) => { setP(i); setR(PRESETS[i][1]()); setDone(null); setErr(''); };
  async function go() {
    setBusy(true); setErr(''); setDone(null); toast('Preparing your statement…');
    const r = await api.call('/api/wallet/statement', { from, to, format: fmt }); setBusy(false);
    if (!ok(r)) return setErr(r.data?.error === 'bad_input' ? 'Choose valid dates (up to 12 months, not in the future).' : errText(r.data?.error));
    saveFile(r.data.dataB64, r.data.filename, r.data.mime); setDone({ n: r.data.count, file: r.data.filename, trunc: r.data.truncated });
  }
  return (<>
    <Header title="Generate statement" onBack={onBack} />
    <p className="lead">A record of every movement on your naira balance, with opening and closing balances. Use the PDF for banks and visa applications, or the CSV for spreadsheets.</p>
    <div className="sect" style={{ marginTop: 0 }}>Period</div>
    <div className="chips">{PRESETS.map(([l], i) => <button key={l} className={`cchip ${p === i ? 'on' : ''}`} onClick={() => pick(i)}>{l}</button>)}</div>
    {p === 3 && (<div className="two-btn" style={{ marginBottom: 16 }}><Field label="From"><input className="input" style={{ fontSize: 16 }} type="date" value={from} max={to} onChange={(e) => setR([e.target.value, to])} /></Field><Field label="To"><input className="input" style={{ fontSize: 16 }} type="date" value={to} min={from} max={dateInput()} onChange={(e) => setR([from, e.target.value])} /></Field></div>)}
    <div className="sect">Format</div>
    <div className="segc"><button className={fmt === 'pdf' ? 'on' : ''} onClick={() => setFmt('pdf')}><FilePdf size={18} style={{ verticalAlign: -4 }} /> PDF</button><button className={fmt === 'csv' ? 'on' : ''} onClick={() => setFmt('csv')}><FileCsv size={18} style={{ verticalAlign: -4 }} /> CSV</button></div>
    {err && <Note kind="bad" icon={<WarningCircle size={22} weight="duotone" />}>{err}</Note>}
    {done && <Note kind="info" icon={<CheckCircle size={22} weight="duotone" />}><b>{done.file}</b> was downloaded with {done.n} transaction{done.n === 1 ? '' : 's'}.{done.trunc && ' Only the first 5,000 are included; pick a shorter period for the rest.'}</Note>}
    <Btn busy={busy} onClick={go}><FileArrowDown size={22} weight="bold" />Download statement</Btn>
  </>);
}
