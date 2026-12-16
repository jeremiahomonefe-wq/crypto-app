import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { SquaresFour, ListMagnifyingGlass, BellRinging, Coins, UsersThree, ClockCounterClockwise, SignOut, ShieldCheck, CircleNotch, Headset } from '@phosphor-icons/react';
import { api, ok, fmtNgn, timeAgo, DEMO } from '../lib/api';
import { Btn, Field, Note, PasswordInput } from '../lib/ui';

const A = '/api/admin';
const post = (p: string, d?: unknown) => api.call(`${A}${p}`, d);
const ERR: Record<string, string> = {
  provider_says_completed: 'The provider says this already completed. Settle it as completed, never as failed.', provider_says_failed: 'The provider says this failed. Settle it as failed.',
  provider_pending: 'The provider still shows it pending. Wait for it to resolve.', needs_acknowledgement: 'The provider could not be checked. Tick the box to confirm you verified it manually.',
  already_final: 'Already settled.', read_only: 'Your role is read-only.', needs_confirm: 'That is a big change. Tick confirm to proceed.', bad_input: 'Check the fields and try again.', slow_down: 'Too many attempts. Wait a few minutes.', invalid_credentials: 'Incorrect email, password or code.', not_owner: 'Only an owner can add admins.', bad_code: 'That code is wrong or already used. Wait for the next one.', email_exists: 'Could not create it. That email may already have an account.',
};
const err = (c?: string) => ERR[c ?? ''] ?? 'Something went wrong.';
const chip = (s: string) => <span className={`pill2 ${s === 'completed' ? 'ok' : s === 'failed' ? 'bad' : 'warn'}`}>{s}</span>;

function Modal({ children, onClose }: { children: ReactNode; onClose: () => void }) { return <div className="modal" onClick={onClose}><div className="box" onClick={(e) => e.stopPropagation()}>{children}</div></div>; }

function Login({ onIn }: { onIn: () => void }) {
  const [f, setF] = useState({ email: '', password: '', code: '' }); const [busy, setBusy] = useState(false); const [e, setE] = useState('');
  const go = async () => { setBusy(true); setE(''); const r = await post('/auth/login', f); setBusy(false); ok(r) ? onIn() : setE(err(r.data?.error)); };
  return (<div className="login"><div className="avatar" style={{ width: 64, height: 64, marginBottom: 18 }}><ShieldCheck size={32} weight="duotone" /></div>
    <h1 style={{ fontSize: 30, margin: '0 0 6px' }}>Admin sign in</h1><p className="lead">Restricted. All activity is logged.</p>
    <Field label="Email"><input className="input" type="email" autoComplete="username" value={f.email} onChange={(x) => setF({ ...f, email: x.target.value.trim() })} /></Field>
    <Field label="Password"><PasswordInput autoComplete="current-password" value={f.password} onChange={(x) => setF({ ...f, password: x.target.value })} /></Field>
    <Field label="Authenticator code"><input className="input" inputMode="numeric" maxLength={6} autoComplete="one-time-code" value={f.code} onChange={(x) => setF({ ...f, code: x.target.value.replace(/\D/g, '') })} onKeyDown={(x) => x.key === 'Enter' && go()} placeholder="6 digits" /></Field>
    {e && <Note kind="bad">{e}</Note>}<Btn busy={busy} disabled={!f.email || !f.password || f.code.length !== 6} onClick={go}>Sign in</Btn></div>);
}

const Stat = ({ label, v, warn }: { label: string; v: ReactNode; warn?: boolean }) => <div className={`stat ${warn ? 'warn' : ''}`}><span>{label}</span><b>{v}</b></div>;

function Overview() {
  const [o, setO] = useState<any>(null);
  useEffect(() => { post('/overview').then((r) => ok(r) && setO(r.data)); }, []);
  if (!o) return <p className="mut">Loading…</p>;
  const hold = (k: string) => -(o.system?.[k] ?? 0);   // contra accounts: holdings = minus balance
  return (<>
    <h1>Overview</h1><p className="subtle">Live position from the ledger. Provider balances are reconciled by the float job; mismatches appear under Alerts.</p>
    <div className="grid4"><Stat label="Customers" v={o.users} /><Stat label="Verified" v={o.verified} /><Stat label="Open withdrawals" v={o.withdrawals_open} /><Stat label="Open buys" v={o.buys_open} />
      <Stat label="Needs review" v={o.withdrawals_review + o.buys_review} warn={o.withdrawals_review + o.buys_review > 0} /><Stat label="Open alerts" v={o.alerts_open} warn={o.alerts_open > 0} /><Stat label="Failed webhooks" v={o.webhooks_failed} warn={o.webhooks_failed > 0} /><Stat label="Frozen accounts" v={o.frozen} /></div>
    <div className="two"><div className="panel"><h2>Ledger</h2><table><tbody>
      <tr><td>Customer balances (we owe)</td><td className="num"><b>{fmtNgn(o.user_liabilities)}</b></td></tr>
      <tr><td>Naira held at Anchor</td><td className="num">{fmtNgn(hold('ext_anchor'))}</td></tr><tr><td>Naira held at Breet</td><td className="num">{fmtNgn(hold('ext_breet'))}</td></tr>
      <tr><td>FX clearing (naira earned selling USD)</td><td className="num">{fmtNgn(o.system?.fx_clearing ?? 0)}</td></tr><tr><td>Fee revenue</td><td className="num">{fmtNgn(o.system?.revenue_fees ?? 0)}</td></tr></tbody></table></div>
    <div className="panel"><h2>Buy rate</h2><p style={{ fontSize: 32, fontWeight: 800, margin: '4px 0' }}>{o.rate ? `₦${o.rate.rate.toLocaleString()}` : 'Not set'}<span className="mut" style={{ fontSize: 14, fontWeight: 500 }}> / $1 {o.rate && `· ${timeAgo(o.rate.at)}`}</span></p>
      <h2>Recent conversions</h2>{(o.conversions ?? []).length === 0 ? <p className="mut">None yet.</p> : <table><tbody>{o.conversions.map((c: any, i: number) => <tr key={i}><td>{fmtNgn(c.ngn_kobo)}</td><td>${(c.usd_cents / 100).toLocaleString()}</td><td className="mono">₦{Number(c.rate).toFixed(2)}</td><td>{timeAgo(c.created_at)}</td><td>{c.accepted ? '' : <span className="pill2 bad">rate ignored</span>}</td></tr>)}</tbody></table>}</div></div>
  </>);
}

function Review({ canEdit }: { canEdit: boolean }) {
  const [d, setD] = useState<any>(null); const [m, setM] = useState<any>(null); const [prov, setProv] = useState<Record<string, string>>({});
  const load = useCallback(() => { post('/review/list').then((r) => ok(r) && setD(r.data)); }, []);
  useEffect(load, [load]);
  const check = async (kind: string, id: string) => { const r = await post('/review/check', { kind, id }); setProv((p) => ({ ...p, [id]: ok(r) ? r.data.provider : 'error' })); };
  const retry = async (id: number) => { await post('/webhooks/retry', { id }); load(); };
  if (!d) return <p className="mut">Loading…</p>;
  const rows = (kind: 'withdrawal' | 'buy', list: any[]) => list.length === 0 ? <p className="mut" style={{ padding: '8px 0' }}>Nothing waiting.</p> : (
    <table><thead><tr><th>Created</th><th className="num">Amount</th><th>Status</th><th>Note</th><th>Provider says</th><th /></tr></thead><tbody>{list.map((x) => (
      <tr key={x.id}><td>{timeAgo(x.created_at)}<div className="mono mut">{x.id.slice(0, 8)}</div></td>
        <td className="num">{kind === 'withdrawal' ? fmtNgn(x.amount) : <>${(x.usd_cents / 100).toLocaleString()} {x.token}</>}</td><td>{chip(x.status)}</td><td>{x.review_note ?? ''}</td>
        <td>{prov[x.id] ? <span className="pill2">{prov[x.id]}</span> : ''}</td>
        <td className="num"><button className="sbtn" onClick={() => check(kind, x.id)}>Check provider</button>{canEdit && <button className="sbtn pri" onClick={() => setM({ kind, item: x })}>Settle…</button>}</td></tr>))}</tbody></table>);
  return (<><h1>Review queue</h1><p className="subtle">Items the system refused to guess about. Settling checks the provider first and is written to the audit log.</p>
    <div className="panel"><h2>Withdrawals</h2>{rows('withdrawal', d.withdrawals)}</div><div className="panel"><h2>Crypto buys</h2>{rows('buy', d.buys)}</div>
    <div className="panel"><h2>Webhooks that did not process</h2>{d.webhooks.length === 0 ? <p className="mut">All clear.</p> : <table><thead><tr><th>Received</th><th>Provider</th><th>Reason</th><th>Tries</th><th /></tr></thead><tbody>{d.webhooks.map((w: any) => <tr key={w.id}><td>{timeAgo(w.received_at)}</td><td>{w.provider}</td><td className="mono">{w.last_error ?? w.status}</td><td>{w.attempts}</td><td className="num">{canEdit && <button className="sbtn" onClick={() => retry(w.id)}>Retry</button>}</td></tr>)}</tbody></table>}</div>
    {m && <Settle m={m} onClose={() => setM(null)} onDone={() => { setM(null); load(); }} />}</>);
}
function Settle({ m, onClose, onDone }: { m: any; onClose: () => void; onDone: () => void }) {
  const [outcome, setOutcome] = useState<'completed' | 'failed'>('failed'); const [reason, setReason] = useState(''); const [ack, setAck] = useState(false); const [busy, setBusy] = useState(false); const [e, setE] = useState('');
  const go = async () => { setBusy(true); setE(''); const r = await post('/review/settle', { kind: m.kind, id: m.item.id, outcome, reason, acknowledgeUnverified: ack }); setBusy(false); ok(r) ? onDone() : setE(err(r.data?.error)); };
  return (<Modal onClose={onClose}><h3>Settle {m.kind}</h3><p className="mut" style={{ marginTop: 0 }}>{m.item.id}</p>
    <Note>Failing a {m.kind} refunds the customer. The server checks the provider and refuses if money actually moved.</Note>
    <div className="seg"><button className={outcome === 'completed' ? 'on' : ''} onClick={() => setOutcome('completed')}>Mark completed</button><button className={outcome === 'failed' ? 'on' : ''} onClick={() => setOutcome('failed')}>Mark failed (refund)</button></div>
    <Field label="Reason and evidence (min 10 characters, goes in the audit log)"><textarea className="input" value={reason} onChange={(x) => setReason(x.target.value)} /></Field>
    <label className="row" style={{ marginBottom: 14 }}><input type="checkbox" checked={ack} onChange={(x) => setAck(x.target.checked)} /><span className="mut">I verified this manually in the provider dashboard (needed only if the provider cannot be queried)</span></label>
    {e && <Note kind="bad">{e}</Note>}<Btn busy={busy} disabled={reason.trim().length < 10} onClick={go}>Confirm settlement</Btn></Modal>);
}

function Alerts({ canEdit }: { canEdit: boolean }) {
  const [rows, setRows] = useState<any[] | null>(null); const load = useCallback(() => { post('/alerts/list').then((r) => ok(r) && setRows(r.data.alerts)); }, []); useEffect(load, [load]);
  if (!rows) return <p className="mut">Loading…</p>;
  return (<><h1>Alerts</h1><p className="subtle">Float, reconciliation and provider problems raised by the background job.</p><div className="panel">{rows.length === 0 ? <p className="mut">No alerts.</p> : <table><thead><tr><th>When</th><th>Kind</th><th>Detail</th><th /></tr></thead><tbody>{rows.map((a) => (
    <tr key={a.id}><td>{timeAgo(a.created_at)}</td><td><b>{a.kind}</b></td><td className="mono">{JSON.stringify(a.detail)}</td><td className="num">{a.acknowledged_at ? <span className="pill2 ok">acknowledged</span> : canEdit && <button className="sbtn" onClick={async () => { await post('/alerts/ack', { id: a.id }); load(); }}>Acknowledge</button>}</td></tr>))}</tbody></table>}</div></>);
}

function Money({ canEdit }: { canEdit: boolean }) {
  const [rate, setRate] = useState(''); const [why, setWhy] = useState(''); const [confirm, setConfirm] = useState(false); const [msg, setMsg] = useState<{ bad: boolean; t: string } | null>(null);
  const [ob, setOb] = useState({ a: '', b: '', why: '' });
  const setRateNow = async () => { const r = await post('/rate/set', { rate: Number(rate), reason: why, confirm }); setMsg(ok(r) ? { bad: false, t: 'Rate updated.' } : { bad: true, t: err(r.data?.error) }); };
  const setOpen = async () => { const r = await post('/opening/set', { anchorKobo: Math.round(Number(ob.a) * 100), breetKobo: Math.round(Number(ob.b) * 100), reason: ob.why }); setMsg(ok(r) ? { bad: false, t: 'Opening balances saved.' } : { bad: true, t: err(r.data?.error) }); };
  return (<><h1>Rates and balances</h1><p className="subtle">{canEdit ? 'Changes are logged with your reason.' : 'Read-only role.'}</p>{msg && <Note kind={msg.bad ? 'bad' : 'info'}>{msg.t}</Note>}
    <div className="two"><div className="panel"><h2>Reference buy rate (₦ per $1)</h2><p className="mut">Quotes add your spread on top. The float job also updates this from real conversions.</p>
      <Field label="New rate"><input className="input" inputMode="decimal" value={rate} onChange={(x) => setRate(x.target.value.replace(/[^0-9.]/g, ''))} /></Field>
      <Field label="Reason"><input className="input" value={why} onChange={(x) => setWhy(x.target.value)} /></Field>
      <label className="row" style={{ marginBottom: 14 }}><input type="checkbox" checked={confirm} onChange={(x) => setConfirm(x.target.checked)} /><span className="mut">Confirm a change of more than 15%</span></label>
      <Btn disabled={!canEdit || !(Number(rate) > 0) || why.trim().length < 10} onClick={setRateNow}>Set rate</Btn></div>
    <div className="panel"><h2>Opening balances (₦)</h2><p className="mut">Money at the providers that predates the ledger, so reconciliation compares like with like.</p>
      <Field label="Anchor"><input className="input" inputMode="decimal" value={ob.a} onChange={(x) => setOb({ ...ob, a: x.target.value.replace(/[^0-9.]/g, '') })} /></Field><Field label="Breet (naira)"><input className="input" inputMode="decimal" value={ob.b} onChange={(x) => setOb({ ...ob, b: x.target.value.replace(/[^0-9.]/g, '') })} /></Field>
      <Field label="Reason"><input className="input" value={ob.why} onChange={(x) => setOb({ ...ob, why: x.target.value })} /></Field><Btn disabled={!canEdit || ob.a === '' || ob.b === '' || ob.why.trim().length < 10} onClick={setOpen}>Save</Btn></div></div></>);
}

function Users({ canEdit }: { canEdit: boolean }) {
  const [q, setQ] = useState(''); const [res, setRes] = useState<any[] | null>(null); const [u, setU] = useState<any>(null); const [fz, setFz] = useState(false);
  const search = async () => { const r = await post('/users/search', { q }); setRes(ok(r) ? r.data.users : []); setU(null); };
  const open = async (id: string) => { const r = await post('/users/get', { id }); ok(r) && setU(r.data); };
  return (<><h1>Customers</h1><p className="subtle">Search by name, 10-digit naira account number, or user id. BVN and selfies are never shown.</p>
    <div className="row" style={{ marginBottom: 18 }}><input className="input" style={{ maxWidth: 420 }} placeholder="Name, account number or id" value={q} onChange={(x) => setQ(x.target.value)} onKeyDown={(x) => x.key === 'Enter' && q.length >= 3 && search()} /><button className="sbtn pri" disabled={q.length < 3} onClick={search}>Search</button></div>
    {res && !u && <div className="panel">{res.length === 0 ? <p className="mut">No matches.</p> : <table><tbody>{res.map((x) => <tr key={x.id}><td><b>{x.full_name ?? 'Unverified'}</b><div className="mono mut">{x.id}</div></td><td>{x.kyc_status}</td><td>{x.frozen && <span className="pill2 bad">frozen</span>}</td><td className="num"><button className="sbtn" onClick={() => open(x.id)}>Open</button></td></tr>)}</tbody></table>}</div>}
    {u && (<><div className="panel"><div className="row" style={{ justifyContent: 'space-between', marginTop: 14 }}><div><h2 style={{ margin: 0 }}>{u.profile.full_name ?? 'Unverified'} {u.profile.frozen && <span className="pill2 bad">frozen</span>}</h2><div className="mono mut">{u.profile.id}</div></div>
      <div><button className="sbtn" onClick={() => setU(null)}>Back</button>{canEdit && <button className={`sbtn ${u.profile.frozen ? 'pri' : 'dng'}`} onClick={() => setFz(true)}>{u.profile.frozen ? 'Unfreeze' : 'Freeze account'}</button>}</div></div>
      <div className="grid4" style={{ marginTop: 16 }}><Stat label="Balance" v={fmtNgn(u.balanceKobo)} /><Stat label="KYC" v={u.profile.kyc_status} /><Stat label="BVN" v={u.profile.bvn_last4 ? `••••${u.profile.bvn_last4}` : '-'} /><Stat label="Naira account" v={<span className="mono" style={{ fontSize: 16 }}>{u.virtualAccount?.account_number ?? '-'}</span>} /></div>
      {u.profile.frozen_reason && <Note kind="bad">Frozen: {u.profile.frozen_reason}</Note>}</div>
    <div className="panel"><h2>Recent ledger</h2><table><tbody>{u.entries.map((e: any) => <tr key={e.id}><td>{timeAgo(e.created_at)}</td><td>{(Array.isArray(e.transactions) ? e.transactions[0] : e.transactions)?.type}</td><td className={`num ${e.amount >= 0 ? 'pos' : ''}`}>{e.amount >= 0 ? '+' : '−'}{fmtNgn(Math.abs(e.amount))}</td><td className="num mut">{fmtNgn(e.balance_after)}</td></tr>)}</tbody></table></div></>)}
    {fz && u && <Freeze u={u} onClose={() => setFz(false)} onDone={() => { setFz(false); open(u.profile.id); }} />}</>);
}
function Freeze({ u, onClose, onDone }: { u: any; onClose: () => void; onDone: () => void }) {
  const [why, setWhy] = useState(''); const [busy, setBusy] = useState(false); const [e, setE] = useState(''); const frozen = !u.profile.frozen;
  return (<Modal onClose={onClose}><h3>{frozen ? 'Freeze account' : 'Unfreeze account'}</h3><p className="mut">{frozen ? 'Blocks withdrawals and purchases and signs the customer out everywhere. Incoming deposits still credit.' : 'Restores normal access.'}</p>
    <Field label="Reason (goes in the audit log)"><textarea className="input" value={why} onChange={(x) => setWhy(x.target.value)} /></Field>{e && <Note kind="bad">{e}</Note>}
    <Btn busy={busy} disabled={why.trim().length < 10} onClick={async () => { setBusy(true); const r = await post('/users/freeze', { id: u.profile.id, frozen, reason: why }); setBusy(false); ok(r) ? onDone() : setE(err(r.data?.error)); }}>{frozen ? 'Freeze' : 'Unfreeze'}</Btn></Modal>);
}

function Audit() {
  const [rows, setRows] = useState<any[] | null>(null); useEffect(() => { post('/audit/list').then((r) => ok(r) && setRows(r.data.rows)); }, []);
  if (!rows) return <p className="mut">Loading…</p>;
  return (<><h1>Audit log</h1><p className="subtle">Append-only. Rows cannot be edited or deleted, even by the database owner.</p><div className="panel"><table><thead><tr><th>When</th><th>Admin</th><th>Action</th><th>Target</th><th>Detail</th><th>IP</th></tr></thead><tbody>{rows.map((r) => (
    <tr key={r.id}><td>{new Date(r.created_at).toLocaleString()}</td><td className="mono">{r.admin_id.slice(0, 8)}</td><td><b>{r.action}</b></td><td className="mono">{r.target ?? ''}</td><td className="mono">{JSON.stringify(r.detail)}</td><td className="mono">{r.ip}</td></tr>))}</tbody></table></div></>);
}

function SupportInbox({ canEdit }: { canEdit: boolean }) {
  const [status, setStatus] = useState<string>('open'); const [rows, setRows] = useState<any[] | null>(null); const [sel, setSel] = useState<string | null>(null);
  const load = useCallback(() => { post('/support/list', { status: status === 'all' ? undefined : status }).then((r) => ok(r) && setRows(r.data.tickets)); }, [status]); useEffect(load, [load]);
  return (<><h1>Support inbox</h1><p className="subtle">Customer messages, suggestions and account-deletion requests. Replies appear in the customer's app and notify them.</p>
    <div className="seg">{['open', 'answered', 'closed', 'all'].map((x) => <button key={x} className={status === x ? 'on' : ''} onClick={() => setStatus(x)}>{x[0].toUpperCase() + x.slice(1)}</button>)}</div>
    <div className="panel">{!rows ? <p className="mut">Loading…</p> : rows.length === 0 ? <p className="mut">Nothing here.</p> : <table><thead><tr><th>Customer</th><th>Subject</th><th>Type</th><th>Status</th><th>Updated</th><th /></tr></thead><tbody>{rows.map((t) => (
      <tr key={t.id}><td>{t.name}</td><td><b>{t.subject}</b></td><td>{t.category.replace('_', ' ')}</td><td>{chip(t.status === 'answered' ? 'completed' : t.status === 'closed' ? 'failed' : 'pending')}</td><td>{timeAgo(t.updated_at)}</td><td className="num"><button className="sbtn pri" onClick={() => setSel(t.id)}>Open</button></td></tr>))}</tbody></table>}</div>
    {sel && <Thread id={sel} canEdit={canEdit} onClose={() => { setSel(null); load(); }} />}</>);
}
function Thread({ id, canEdit, onClose }: { id: string; canEdit: boolean; onClose: () => void }) {
  const [d, setD] = useState<any>(null); const [text, setText] = useState(''); const [busy, setBusy] = useState(false); const [e, setE] = useState('');
  const load = () => post('/support/thread', { id }).then((r) => ok(r) && setD(r.data)); useEffect(() => { load(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  const act = async (path: string, body: object) => { setBusy(true); setE(''); const r = await post(path, body); setBusy(false); if (!ok(r)) return setE(err(r.data?.error)); setText(''); load(); };
  return (<Modal onClose={onClose}>{!d ? <p className="mut">Loading…</p> : (<><h3>{d.ticket.subject}</h3><p className="mut" style={{ marginTop: 0 }}>{d.name} · {d.ticket.category.replace('_', ' ')} · {d.ticket.status}</p>
    <div className="msgs" style={{ maxHeight: 300, overflow: 'auto' }}>{d.messages.map((m: any) => <div key={m.id} className={`msg ${m.author === 'admin' ? 'me' : ''}`}>{m.body}<small>{m.author === 'admin' ? 'Support' : 'Customer'} · {timeAgo(m.created_at)}</small></div>)}</div>
    {canEdit && d.ticket.status !== 'closed' && (<><textarea className="input" maxLength={1500} value={text} onChange={(x) => setText(x.target.value)} placeholder="Write a reply (the customer sees this)" />{e && <Note kind="bad">{e}</Note>}<div className="spacer" />
      <Btn busy={busy} disabled={!text.trim()} onClick={() => act('/support/reply', { id, message: text })}>Send reply</Btn><Btn variant="ghost" onClick={() => act('/support/close', { id })}>Close conversation</Btn></>)}</>)}</Modal>);
}

function Team() {
  const blank = { email: '', password: '', role: 'viewer', code: '' };
  const [f, setF] = useState(blank); const [busy, setBusy] = useState(false); const [e, setE] = useState(''); const [made, setMade] = useState<{ email: string; secret: string } | null>(null);
  const go = async () => { setBusy(true); setE(''); setMade(null); const r = await post('/admins/add', f); setBusy(false); if (!ok(r)) return setE(err(r.data?.error)); setMade({ email: f.email, secret: r.data.secret }); setF(blank); };
  return (<><h1>Team</h1><p className="subtle">Add another admin. Every addition is written to the audit log.</p>
    <div className="panel" style={{ maxWidth: 460 }}>
      {made && <Note kind="info">Created {made.email}. Authenticator setup key, shown once: <b className="mono">{made.secret}</b></Note>}
      <Field label="New email"><input className="input" type="email" autoComplete="off" value={f.email} onChange={(x) => setF({ ...f, email: x.target.value.trim() })} /></Field>
      <Field label="Temporary password"><PasswordInput autoComplete="new-password" value={f.password} onChange={(x) => setF({ ...f, password: x.target.value })} /></Field>
      <div className="seg">{['viewer', 'admin'].map((r) => <button key={r} className={f.role === r ? 'on' : ''} onClick={() => setF({ ...f, role: r })}>{r === 'admin' ? 'Admin (can change)' : 'Viewer (read only)'}</button>)}</div>
      <Field label="Your authenticator code"><input className="input" inputMode="numeric" maxLength={6} value={f.code} onChange={(x) => setF({ ...f, code: x.target.value.replace(/\D/g, '') })} /></Field>
      {e && <Note kind="bad">{e}</Note>}<Btn busy={busy} disabled={!f.email || !f.password || f.code.length !== 6} onClick={go}>Add admin</Btn></div></>);
}

const NAV = [['overview', 'Overview', SquaresFour], ['review', 'Review queue', ListMagnifyingGlass], ['alerts', 'Alerts', BellRinging], ['money', 'Rates & balances', Coins], ['support', 'Support', Headset], ['users', 'Customers', UsersThree], ['audit', 'Audit log', ClockCounterClockwise], ['team', 'Team', UsersThree]] as const;
export default function AdminApp() {
  const [me, setMe] = useState<null | false | { role: 'admin' | 'viewer'; owner?: boolean }>(DEMO ? { role: 'admin' } : null); const [tab, setTab] = useState<(typeof NAV)[number][0]>('overview'); const [badge, setBadge] = useState(0);
  const check = useCallback(() => { post('/auth/me').then((r) => setMe(ok(r) ? { role: r.data.role, owner: r.data.owner } : false), () => setMe(false)); }, []);
  useEffect(() => { if (!DEMO) check(); }, [check]);
  useEffect(() => { if (me) post('/overview').then((r) => ok(r) && setBadge(r.data.withdrawals_review + r.data.buys_review + r.data.alerts_open)); }, [me, tab]);
  if (me === null) return <div style={{ display: 'grid', placeItems: 'center', height: '100dvh' }}><CircleNotch size={36} className="spin mut" /></div>;
  if (me === false) return <Login onIn={check} />;
  const canEdit = me.role === 'admin';
  return (<div className="adm"><aside className="side"><div className="brand"><span><ShieldCheck size={20} weight="fill" /></span>Admin</div>
    {NAV.filter(([k]) => k !== 'team' || me.owner).map(([k, label, I]) => <button key={k} className={`nv ${tab === k ? 'on' : ''}`} onClick={() => setTab(k)}><I size={22} weight={tab === k ? 'fill' : 'bold'} />{label}{k === 'review' && badge > 0 && <span className="badge">{badge}</span>}</button>)}
    <div className="sp-grow" style={{ flex: 1 }} /><div className="mut role" style={{ padding: '0 12px 8px', fontSize: 13 }}>Role: <b>{me.role}</b></div>
    <button className="nv" onClick={async () => { await post('/auth/logout'); setMe(false); }}><SignOut size={22} weight="bold" />Sign out</button></aside>
    <main className="main">{tab === 'overview' && <Overview />}{tab === 'review' && <Review canEdit={canEdit} />}{tab === 'alerts' && <Alerts canEdit={canEdit} />}{tab === 'money' && <Money canEdit={canEdit} />}{tab === 'support' && <SupportInbox canEdit={canEdit} />}{tab === 'users' && <Users canEdit={canEdit} />}{tab === 'audit' && <Audit />}{tab === 'team' && me.owner && <Team />}</main></div>);
}
