import { useEffect, useState, type ReactNode } from 'react';
import { SealCheck, UserCircle, ShieldCheck, Coins, Sliders, Lightbulb, Headset, DotsThreeCircle, SignOut, Trophy, IdentificationCard, LockKey, Password, Devices, Moon, Sun, Desktop, Warning, CheckCircle, PencilSimple, Eye, FileText, Trash, ShieldWarning } from '@phosphor-icons/react';
import { api, ok, errText, fmtNgn, timeAgo, getTheme, setTheme, type Theme } from '../lib/api';
import { AssetIcon, Btn, CopyBtn, Field, Header, Note, Sheet, Skeleton, SRow, Toggle } from '../lib/ui';
import PinSetup from './PinSetup';
import type { Open, Page } from './nav';

export default function Profile({ open }: { open: Open }) {
  const [p, setP] = useState<any>(null); const [r, setR] = useState<any>(null);
  useEffect(() => { api.call('/api/account/profile').then((x) => ok(x) && setP(x.data)); api.call('/api/account/rewards').then((x) => ok(x) && setR(x.data)); }, []);
  return (<>
    <h1 className="page-h">Profile</h1>
    {!p ? <Skeleton h={120} /> : (<div className="card" style={{ textAlign: 'center' }}>
      <div className="avatar" style={{ width: 72, height: 72, margin: '0 auto 12px', fontWeight: 800, fontSize: 28 }}>{(p.name ?? '?')[0]}</div>
      <div style={{ fontSize: 21, fontWeight: 750 }}>{p.name}</div>
      {p.username ? <div className="mut">@{p.username}</div> : <button className="link" onClick={() => open('edit-profile')}>Claim your username</button>}
      <div className="row pos" style={{ justifyContent: 'center', gap: 6, fontWeight: 600, fontSize: 14.5, margin: '8px 0 12px' }}><SealCheck size={18} weight="fill" /> Identity verified</div>
      <button className="btn outline" style={{ height: 46, fontSize: 15, width: 'auto', padding: '0 22px', display: 'inline-flex' }} onClick={() => open('edit-profile')}><PencilSimple size={18} weight="bold" />Edit profile</button></div>)}
    <div className="grp"><button className="srow" onClick={() => open('rewards')}><span className="ic"><Trophy size={22} weight="duotone" /></span><div><div className="t">Level {r?.level.level ?? '…'} · {r?.level.name ?? ''}</div><div className="s">{r ? `${r.points.toLocaleString()} points` : ''}</div></div><span className="lvl" style={{ marginLeft: 'auto' }}>{r ? `Level ${r.level.level}` : ''}</span></button></div>

    <div className="sect">Settings</div>
    <div className="grp">
      <SRow icon={<IdentificationCard size={22} weight="duotone" />} title="Account settings" sub="KYC, user level & limits" onClick={() => open('account-settings')} />
      <SRow icon={<Coins size={22} weight="duotone" />} title="Crypto settings" sub="Your crypto deposit addresses" onClick={() => open('crypto-settings')} />
      <SRow icon={<ShieldCheck size={22} weight="duotone" />} title="Security settings" sub="PIN, password and devices" onClick={() => open('security')} />
      <SRow icon={<Sliders size={22} weight="duotone" />} title="Preferences" sub="Theme and display options" onClick={() => open('preferences')} />
      <SRow icon={<Lightbulb size={22} weight="duotone" />} title="Suggestions box" sub="We would appreciate your suggestions" onClick={() => open('suggestions')} />
      <SRow icon={<Headset size={22} weight="duotone" />} title="Help & support" sub="Chat with our team" onClick={() => open('support')} />
      <SRow icon={<DotsThreeCircle size={22} weight="duotone" />} title="Others" sub="Terms, privacy and more" onClick={() => open('others')} />
      <button className="srow" onClick={async () => { await api.call('/api/auth/logout'); location.reload(); }}><span className="ic" style={{ background: 'var(--neg-soft)', color: 'var(--neg)' }}><SignOut size={22} weight="duotone" /></span><div className="t">Log out</div></button>
    </div>
  </>);
}

export function EditProfile({ onBack }: { onBack: () => void }) {
  const [p, setP] = useState<any>(null); const [u, setU] = useState(''); const [busy, setBusy] = useState(false); const [msg, setMsg] = useState<{ bad: boolean; t: string } | null>(null);
  useEffect(() => { api.call('/api/account/profile').then((r) => { if (ok(r)) { setP(r.data); setU(r.data.username ?? ''); } }); }, []);
  async function save() { setBusy(true); setMsg(null); const r = await api.call('/api/account/username', { username: u.toLowerCase() }); setBusy(false); ok(r) ? setMsg({ bad: false, t: 'Saved.' }) : setMsg({ bad: true, t: errText(r.data?.error) }); }
  if (!p) return <><Header title="Edit profile" onBack={onBack} /><Skeleton h={160} /></>;
  const row = (l: string, v: string) => <div className="kv"><span>{l}</span><b>{v}</b></div>;
  return (<><Header title="Edit profile" onBack={onBack} />
    <div className="card">{row('Name', p.name)}{row('Email', p.email ?? '-')}{p.bvnLast4 && row('BVN', `•••••••${p.bvnLast4}`)}<p className="mut-sm" style={{ margin: '8px 0 0' }}>Your legal name comes from your verified identity and can't be edited.</p></div>
    <Field label="Username"><input className="input" value={u} maxLength={20} autoCapitalize="off" onChange={(e) => setU(e.target.value.replace(/[^a-zA-Z0-9_]/g, ''))} placeholder="e.g. ada_obi" /></Field>
    {msg && <Note kind={msg.bad ? 'bad' : 'info'}>{msg.t}</Note>}<Btn busy={busy} disabled={u.length < 3 || u === p.username} onClick={save}>Save username</Btn></>);
}

export function AccountSettings({ onBack, open }: { onBack: () => void; open: Open }) {
  const [p, setP] = useState<any>(null); const [r, setR] = useState<any>(null);
  useEffect(() => { api.call('/api/account/profile').then((x) => ok(x) && setP(x.data)); api.call('/api/account/rewards').then((x) => ok(x) && setR(x.data)); }, []);
  if (!p || !r) return <><Header title="Account settings" onBack={onBack} /><Skeleton h={200} /></>;
  const cur = r.benefits.find((b: any) => b.level === r.level.level);
  return (<><Header title="Account settings" onBack={onBack} />
    <div className="card"><div className="kv"><span>Identity (KYC)</span><b className="pos"><CheckCircle size={16} weight="fill" style={{ verticalAlign: -3 }} /> Verified</b></div><div className="kv"><span>Member since</span><b>{new Date(p.memberSince).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}</b></div>
      <div className="kv"><span>User level</span><b>Level {r.level.level} · {r.level.name}</b></div><div className="kv"><span>Daily withdrawal limit</span><b>{fmtNgn(cur.withdrawDailyKobo)}</b></div><div className="kv"><span>Points</span><b>{r.points.toLocaleString()}</b></div></div>
    <p className="mut-sm">Trade more to reach higher levels and raise your daily withdrawal limit.</p><Btn variant="soft" onClick={() => open('rewards')}><Trophy size={20} weight="bold" />View rewards</Btn></>);
}

export function CryptoSettings({ onBack, open }: { onBack: () => void; open: Open }) {
  const [a, setA] = useState<any[] | null>(null); useEffect(() => { api.call('/api/wallet/addresses').then((r) => ok(r) && setA(r.data.addresses)); }, []);
  return (<><Header title="Crypto settings" onBack={onBack} />
    <Note kind="info" icon={<Coins size={22} weight="duotone" />}>Everything you deposit is converted to naira and credited to your naira balance. Your addresses below are permanent and yours alone.</Note>
    <div className="sect" style={{ marginTop: 6 }}>Your deposit addresses</div>
    {a === null ? <Skeleton h={70} /> : a.length === 0 ? <div className="empty"><div className="ic"><Coins size={30} weight="duotone" /></div><b>No addresses yet</b>Open Assets and pick a crypto to get yours.</div> : a.map((x, i) => (
      <div className="card" key={i} style={{ padding: 14 }}><div className="row" style={{ gap: 12 }}><AssetIcon symbol={x.symbol} icon={x.icon} size={40} /><div><b>{x.name}</b><div className="mut-sm">{x.network}</div></div></div><div className="addr" style={{ margin: '12px 0 8px' }}>{x.address}</div><CopyBtn text={x.address} label="Copy address" /></div>))}
    <Btn variant="soft" onClick={() => open('assets')}>Browse assets</Btn></>);
}

export function Security({ onBack }: { onBack: () => void }) {
  const [pin, setPin] = useState(false); const [pw, setPw] = useState(false); const [cur, setCur] = useState(''); const [nxt, setNxt] = useState(''); const [pwErr, setPwErr] = useState(''); const [pwOk, setPwOk] = useState(false); const [busy, setBusy] = useState(false);
  const [sess, setSess] = useState<any[] | null>(null); const load = () => api.call('/api/account/sessions').then((r) => ok(r) && setSess(r.data.sessions)); useEffect(() => { load(); }, []);
  if (pin) return <PinSetup changing onDone={() => setPin(false)} onClose={() => setPin(false)} />;
  return (<><Header title="Security settings" onBack={onBack} />
    <div className="grp"><SRow icon={<LockKey size={22} weight="duotone" />} title="Change transaction PIN" sub="Approves withdrawals and purchases" onClick={() => setPin(true)} />
      <SRow icon={<Password size={22} weight="duotone" />} title="Change password" sub="You will be signed out on other devices" onClick={() => { setPw(true); setPwErr(''); setPwOk(false); setCur(''); setNxt(''); }} /></div>
    <div className="sect">Where you're signed in</div>
    {sess === null ? <Skeleton h={64} /> : <div className="grp">{sess.map((s) => (<div className="srow" key={s.handle}><span className="ic"><Devices size={22} weight="duotone" /></span><div><div className="t">{s.device}{s.current && <span className="chip" style={{ marginLeft: 8, background: 'var(--pos-soft)', color: 'var(--pos)' }}>This device</span>}</div><div className="s">{s.ip} · {timeAgo(s.lastSeen)}</div></div>
      {!s.current && <button className="link" style={{ marginLeft: 'auto' }} onClick={async () => { await api.call('/api/account/sessions/revoke', { handle: s.handle }); load(); }}>Sign out</button>}</div>))}</div>}
    {sess && sess.length > 1 && <Btn variant="soft" onClick={async () => { await api.call('/api/account/sessions/revoke-others'); load(); }}><SignOut size={20} weight="bold" />Sign out all other devices</Btn>}
    <Note icon={<ShieldWarning size={22} weight="duotone" />}>Don't recognise a device? Sign it out and change your password right away.</Note>
    {pw && (<Sheet onClose={() => setPw(false)}><h3>Change password</h3><p className="sub">Use 10+ characters you do not use elsewhere</p>
      {pwOk ? <Note kind="info">Password updated. Other devices were signed out.</Note> : (<>
        <input className="input" style={{ fontSize: 17, marginBottom: 12 }} type="password" autoComplete="current-password" placeholder="Current password" value={cur} onChange={(e) => setCur(e.target.value)} />
        <input className="input" style={{ fontSize: 17, marginBottom: 14 }} type="password" autoComplete="new-password" placeholder="New password" value={nxt} onChange={(e) => setNxt(e.target.value)} />
        {pwErr && <Note kind="bad">{pwErr}</Note>}
        <Btn busy={busy} disabled={!cur || nxt.length < 10} onClick={async () => { setBusy(true); const r = await api.call('/api/auth/password/change', { current: cur, next: nxt }); setBusy(false); ok(r) ? (setPwOk(true), load()) : setPwErr(errText(r.data?.error)); }}>Update password</Btn></>)}</Sheet>)}</>);
}

export function Preferences({ onBack }: { onBack: () => void }) {
  const [t, setT] = useState<Theme>(getTheme()); const [hide, setHide] = useState(() => localStorage.getItem('hide-balance') === '1');
  return (<><Header title="Preferences" onBack={onBack} />
    <div className="sect" style={{ marginTop: 0 }}>Theme</div>
    <div className="segc">{([['light', 'Light', Sun], ['dark', 'Dark', Moon], ['system', 'System', Desktop]] as const).map(([k, l, I]) => <button key={k} className={t === k ? 'on' : ''} onClick={() => { setT(k); setTheme(k); }}><I size={17} style={{ verticalAlign: -3 }} /> {l}</button>)}</div>
    <p className="mut-sm">System follows your device's light or dark setting.</p>
    <div className="sect">Display</div>
    <div className="grp"><div className="srow"><span className="ic"><Eye size={22} weight="duotone" /></span><div><div className="t">Hide balance by default</div><div className="s">Shows ₦ •••• until you tap the eye</div></div>
      <Toggle on={hide} label="Hide balance by default" onChange={(v) => { setHide(v); try { localStorage.setItem('hide-balance', v ? '1' : '0'); } catch { /* ignore */ } }} /></div></div>
    <p className="mut-sm">These settings are saved on this device only.</p></>);
}

export function Others({ onBack, open }: { onBack: () => void; open: Open }) {
  const [info, setInfo] = useState<any>(null); useEffect(() => { api.call('/api/support/info').then((r) => ok(r) && setInfo(r.data)); }, []);
  const link = (url: string | null, icon: ReactNode, t: string) => url ? <a className="srow" href={url} target="_blank" rel="noopener noreferrer" style={{ color: 'inherit', textDecoration: 'none' }}><span className="ic">{icon}</span><div className="t">{t}</div></a> : null;
  return (<><Header title="Others" onBack={onBack} />
    <div className="grp">{link(info?.termsUrl, <FileText size={22} weight="duotone" />, 'Terms of service')}{link(info?.privacyUrl, <ShieldCheck size={22} weight="duotone" />, 'Privacy policy')}
      <SRow icon={<Eye size={22} weight="duotone" />} title="Learn" sub="Guides and tips" onClick={() => open('learn')} />
      <button className="srow" onClick={() => open('suggestions')}><span className="ic"><Lightbulb size={22} weight="duotone" /></span><div className="t">Suggestions box</div></button></div>
    <div className="sect">Danger zone</div>
    <div className="grp"><DeleteRow /></div></>);
}
function DeleteRow() {
  const [sure, setSure] = useState(false); const [done, setDone] = useState(false); const [busy, setBusy] = useState(false);
  return (<>
    <button className="srow" onClick={() => setSure(true)}><span className="ic" style={{ background: 'var(--neg-soft)', color: 'var(--neg)' }}><Trash size={22} weight="duotone" /></span><div><div className="t" style={{ color: 'var(--neg)' }}>Request account deletion</div><div className="s">Your balance must be zero</div></div></button>
    {sure && (<Sheet onClose={() => setSure(false)}><h3>Delete your account?</h3><p className="sub">This sends a request to our team. Withdraw your balance first. We will confirm before anything is removed.</p>
      {done ? <Note kind="info" icon={<CheckCircle size={22} weight="duotone" />}>Request sent. We'll reply in Help &amp; support.</Note> : <><Note kind="bad" icon={<Warning size={22} weight="duotone" />}>Deleting is permanent once confirmed.</Note>
        <Btn busy={busy} onClick={async () => { setBusy(true); const r = await api.call('/api/support/create', { category: 'account_deletion', subject: 'Account deletion request', message: 'Please delete my account.' }); setBusy(false); if (ok(r)) setDone(true); }}>Send request</Btn></>}</Sheet>)}</>);
}
export type { Page };
export { UserCircle };
