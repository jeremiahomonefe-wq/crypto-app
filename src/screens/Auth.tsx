import { useState } from 'react';
import { Wallet, EnvelopeSimple, LockKey } from '@phosphor-icons/react';
import { api, ok, errText } from '../lib/api';
import { Btn, Field, Note } from '../lib/ui';

export default function Auth({ onSignedIn }: { onSignedIn: () => void }) {
  const [mode, setMode] = useState<'in' | 'up' | 'forgot'>('in');
  const [email, setEmail] = useState(''); const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState<{ bad: boolean; text: string } | null>(null);

  async function submit() {
    setBusy(true); setMsg(null);
    const path = { in: '/api/auth/login', up: '/api/auth/signup', forgot: '/api/auth/reset/request' }[mode];
    const ref = mode === 'up' ? sessionStorage.getItem('ref') ?? undefined : undefined;
    const r = await api.call(path, { email, password: mode === 'forgot' ? undefined : password, ref });
    setBusy(false);
    if (!ok(r)) return setMsg({ bad: true, text: errText(r.data?.error) });
    if (mode === 'in') return onSignedIn();
    setMsg({ bad: false, text: mode === 'up' ? 'Check your email to confirm your account, then sign in.' : 'If that email has an account, a reset link is on its way. It expires soon.' });
  }
  const valid = /\S+@\S+\.\S+/.test(email) && (mode === 'forgot' || password.length >= (mode === 'up' ? 10 : 1));
  const title = { in: 'Welcome back', up: 'Create your account', forgot: 'Reset your password' }[mode];
  return (
    <div className="app flow auth">
      <div className="avatar logo"><Wallet size={36} weight="duotone" /></div>
      <h1>{title}</h1>
      <p className="lead">{{ in: 'Sign in to buy, sell and withdraw.', up: 'Buy and sell crypto with naira, securely.', forgot: 'We will email you a one-time link.' }[mode]}</p>
      <Field label="Email"><input className="input" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value.trim())} placeholder="you@example.com" /></Field>
      {mode !== 'forgot' && <Field label={mode === 'up' ? 'Password (10+ characters)' : 'Password'}><input className="input" type="password" autoComplete={mode === 'in' ? 'current-password' : 'new-password'} value={password} onChange={(e) => setPassword(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && valid && submit()} placeholder="••••••••••" /></Field>}
      {msg && <Note kind={msg.bad ? 'bad' : 'info'} icon={msg.bad ? <LockKey size={22} weight="duotone" /> : <EnvelopeSimple size={22} weight="duotone" />}>{msg.text}</Note>}
      <Btn onClick={submit} busy={busy} disabled={!valid}>{{ in: 'Sign in', up: 'Create account', forgot: 'Send reset link' }[mode]}</Btn>
      <div className="spacer" />
      {mode === 'in' && <p className="center"><button className="link" onClick={() => { setMode('forgot'); setMsg(null); }}>Forgot password?</button></p>}
      <p className="center mut">{mode === 'in' ? 'New here? ' : mode === 'up' ? 'Already have an account? ' : 'Remembered it? '}<button className="link" onClick={() => { setMode(mode === 'in' ? 'up' : 'in'); setMsg(null); }}>{mode === 'in' ? 'Create an account' : 'Sign in'}</button></p>
    </div>
  );
}
