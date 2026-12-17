import { useState } from 'react';
import { EnvelopeSimple, LockKey, CaretLeft } from '@phosphor-icons/react';
import { api, ok, errText } from '../lib/api';
import { Btn, Field, Note, PasswordInput } from '../lib/ui';

export default function Auth({ onSignedIn }: { onSignedIn: () => void }) {
  const [mode, setMode] = useState<'hi' | 'in' | 'up' | 'forgot'>('hi');
  const [email, setEmail] = useState(''); const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState<{ bad: boolean; text: string } | null>(null);

  const go = (m: 'hi' | 'in' | 'up' | 'forgot') => { setMode(m); setMsg(null); };
  async function submit() {
    if (mode === 'hi') return;
    setBusy(true); setMsg(null);
    const path = { in: '/api/auth/login', up: '/api/auth/signup', forgot: '/api/auth/reset/request' }[mode];
    const ref = mode === 'up' ? sessionStorage.getItem('ref') ?? undefined : undefined;
    const r = await api.call(path, { email, password: mode === 'forgot' ? undefined : password, ref });
    setBusy(false);
    if (!ok(r)) return setMsg({ bad: true, text: errText(r.data?.error) });
    if (mode === 'in') return onSignedIn();
    setMsg({ bad: false, text: mode === 'up' ? 'Check your email to confirm your account, then sign in.' : 'If that email has an account, a reset link is on its way. It expires soon.' });
  }
  const valid = /\S+@\S+\.\S+/.test(email) && (mode === 'forgot' || password.length >= 1);
  if (mode === 'hi') return (
    <div className="app flow welcome">
      <div className="coins" aria-hidden><i>₦</i><i>₮</i><i>₿</i></div>
      <h1>Sell crypto, get naira<br />in your bank</h1>
      <div className="spacer" />
      <button className="wbtn light" onClick={() => go('up')}>Create an account</button>
      <button className="wbtn dark" onClick={() => go('in')}>Login</button>
    </div>
  );
  const title = { in: 'Let’s log in', up: 'Create your account', forgot: 'Reset your password' }[mode];
  return (
    <div className="app flow auth">
      <div className="auth-top">
        <button className="back-o" aria-label="Back" onClick={() => go(mode === 'forgot' ? 'in' : 'hi')}><CaretLeft size={20} weight="bold" /></button>
        <button className="chip-btn" onClick={() => go(mode === 'up' ? 'in' : 'up')}>{mode === 'up' ? 'Login' : 'Create account'}</button>
      </div>
      <h1>{title}</h1>
      <p className="lead">{{ in: 'Ready to manage your money?', up: 'It takes about a minute.', forgot: 'We will email you a one-time link.' }[mode]}</p>
      <Field label="Email address"><input className="input" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value.trim())} placeholder="you@example.com" /></Field>
      {mode !== 'forgot' && <Field label="Password"><PasswordInput autoComplete={mode === 'in' ? 'current-password' : 'new-password'} value={password} onChange={(e) => setPassword(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && valid && submit()} /></Field>}
      {mode === 'in' && <p style={{ textAlign: 'right', margin: '0 0 12px' }}><button className="link" onClick={() => go('forgot')}>Forgot password?</button></p>}
      {msg && <Note kind={msg.bad ? 'bad' : 'info'} icon={msg.bad ? <LockKey size={22} weight="duotone" /> : <EnvelopeSimple size={22} weight="duotone" />}>{msg.text}</Note>}
      <div className="spacer" />
      <Btn onClick={submit} busy={busy} disabled={!valid}>{{ in: 'Proceed', up: 'Create account', forgot: 'Send reset link' }[mode]}</Btn>
    </div>
  );
}
