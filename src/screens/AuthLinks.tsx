import { useEffect, useState } from 'react';
import { CheckCircle, XCircle, CircleNotch, LockKey } from '@phosphor-icons/react';
import { api, ok, errText } from '../lib/api';
import { Btn, Field, Note } from '../lib/ui';

// Landing pages for the emailed one-time links. Tokens are single-use and expire; the URL is cleaned straight away.
const clean = () => history.replaceState(null, '', '/');
const Done = ({ good, title, text, onDone }: { good: boolean; title: string; text: string; onDone: () => void }) => (
  <div className="app flow status"><div className="big" style={{ background: good ? 'var(--pos-soft)' : 'var(--neg-soft)', color: good ? 'var(--pos)' : 'var(--neg)' }}>{good ? <CheckCircle size={54} weight="fill" /> : <XCircle size={54} weight="fill" />}</div>
    <h2>{title}</h2><p>{text}</p><div style={{ width: '100%', marginTop: 28 }}><Btn onClick={onDone}>Continue to sign in</Btn></div></div>);

export function ConfirmEmail({ tokenHash, onDone }: { tokenHash: string; onDone: () => void }) {
  const [st, setSt] = useState<'wait' | 'ok' | 'bad'>('wait');
  useEffect(() => { clean(); api.call('/api/auth/confirm', { tokenHash }).then((r) => setSt(ok(r) ? 'ok' : 'bad')); }, [tokenHash]);
  if (st === 'wait') return <div className="app" style={{ display: 'grid', placeItems: 'center' }}><CircleNotch size={36} weight="bold" className="spin mut" /></div>;
  return <Done good={st === 'ok'} title={st === 'ok' ? 'Email confirmed' : 'Link expired'} text={st === 'ok' ? 'Your account is ready. Sign in to continue.' : 'That link has expired or was already used. Sign in to request a new one.'} onDone={onDone} />;
}

export function ResetPassword({ tokenHash, onDone }: { tokenHash: string; onDone: () => void }) {
  const [pw, setPw] = useState(''); const [busy, setBusy] = useState(false); const [err, setErr] = useState(''); const [done, setDone] = useState(false);
  useEffect(() => { clean(); }, []);
  async function go() { setBusy(true); setErr(''); const r = await api.call('/api/auth/reset/confirm', { tokenHash, password: pw }); setBusy(false); ok(r) ? setDone(true) : setErr(errText(r.data?.error)); }
  if (done) return <Done good title="Password updated" text="For your safety you have been signed out everywhere. Sign in with your new password." onDone={onDone} />;
  return (<div className="app flow auth"><div className="avatar logo"><LockKey size={34} weight="duotone" /></div><h1>Choose a new password</h1><p className="lead">At least 10 characters. Avoid anything easy to guess.</p>
    <Field label="New password"><input className="input" type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} /></Field>
    {err && <Note kind="bad">{err}</Note>}<Btn busy={busy} disabled={pw.length < 10} onClick={go}>Update password</Btn></div>);
}
