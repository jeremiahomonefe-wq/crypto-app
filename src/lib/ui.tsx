import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, Backspace, CaretRight, CircleNotch, Copy, Check, Eye, EyeSlash } from '@phosphor-icons/react';

export const TOKEN_COLORS: Record<string, string> = { USDT: '#26a17b', USDC: '#2775ca', BTC: '#f7931a', ETH: '#627eea', TRX: '#e50914', SOL: '#9945ff' };
export function TokenIcon({ symbol, size = 52 }: { symbol: string; size?: number }) {
  return (
    <span style={{ width: size, height: size, borderRadius: '50%', background: TOKEN_COLORS[symbol] ?? '#3a30f2', display: 'grid', placeItems: 'center', color: '#fff', fontWeight: 800, fontSize: size * 0.4, flex: 'none', boxShadow: 'inset 0 -6px 12px rgba(0,0,0,.14)' }}>
      {symbol === 'USDT' ? '₮' : symbol === 'USDC' ? '$' : symbol.slice(0, 1)}
    </span>
  );
}

export function useWide(min = 1024) {
  const q = `(min-width:${min}px)`; const [w, setW] = useState(() => matchMedia(q).matches);
  useEffect(() => { const m = matchMedia(q); const f = () => setW(m.matches); m.addEventListener('change', f); return () => m.removeEventListener('change', f); }, [q]);
  return w;
}
// Breet's own icon when available (https only, no referrer); a coloured badge if it is missing or fails to load.
export function AssetIcon({ symbol, icon, size = 52 }: { symbol: string; icon?: string; size?: number }) {
  const [bad, setBad] = useState(false);
  return icon && !bad
    ? <img src={icon} width={size} height={size} alt="" referrerPolicy="no-referrer" loading="lazy" onError={() => setBad(true)} style={{ borderRadius: '50%', flex: 'none', background: '#f1f1f4', objectFit: 'cover' }} />
    : <TokenIcon symbol={symbol} size={size} />;
}

export const Toggle = ({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) =>
  <button className={`tg ${on ? 'on' : ''}`} role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)} />;

export function Ring({ percent, size = 54, stroke = 6, color = '#fff', track = 'rgba(255,255,255,.3)' }: { percent: number; size?: number; stroke?: number; color?: string; track?: string }) {
  const r = (size - stroke) / 2, c = 2 * Math.PI * r;
  return (<svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="rg" role="img" aria-label={`${percent}% complete`}>
    <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={track} strokeWidth={stroke} />
    <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - percent / 100)} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
    <text x="50%" y="50%" textAnchor="middle" dominantBaseline="central" fontSize={size * 0.26} fontWeight="700" fill={color}>{percent}%</text></svg>);
}
// Settings-style row: icon, title, subtitle, chevron.
export function SRow({ icon, title, sub, onClick, right }: { icon: ReactNode; title: string; sub?: string; onClick?: () => void; right?: ReactNode }) {
  const inner = (<><span className="ic">{icon}</span><div style={{ minWidth: 0 }}><div className="t">{title}</div>{sub && <div className="s">{sub}</div>}</div>{right ?? <CaretRight size={18} />}</>);
  return onClick ? <button className="srow" onClick={onClick}>{inner}</button> : <div className="srow">{inner}</div>;
}

export function Header({ title, onBack }: { title: string; onBack: () => void }) {
  return (<div className="head"><button className="back" onClick={onBack} aria-label="Back"><ArrowLeft size={22} weight="bold" /></button><h1>{title}</h1></div>);
}
export function Btn({ children, busy, variant, ...p }: { children: ReactNode; busy?: boolean; variant?: 'soft' | 'ghost' } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (<button {...p} disabled={p.disabled || busy} className={`btn ${variant ?? ''}`}>{busy ? <CircleNotch size={24} weight="bold" className="spin" /> : children}</button>);
}
export function PasswordInput({ style, ...p }: React.InputHTMLAttributes<HTMLInputElement>) {
  const [show, setShow] = useState(false);
  return (<div style={{ position: 'relative', marginBottom: style?.marginBottom }}>
    <input {...p} className="input" style={{ ...style, marginBottom: 0, paddingRight: 56 }} type={show ? 'text' : 'password'} autoCapitalize="none" autoCorrect="off" spellCheck={false} />
    <button type="button" onClick={() => setShow(!show)} aria-label={show ? 'Hide password' : 'Show password'} aria-pressed={show}
      style={{ position: 'absolute', right: 6, top: '50%', transform: 'translateY(-50%)', width: 44, height: 44, display: 'grid', placeItems: 'center', background: 'none', border: 0, color: 'var(--mut)', cursor: 'pointer' }}>
      {show ? <EyeSlash size={22} /> : <Eye size={22} />}</button>
  </div>);
}
export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (<div className="field"><label>{label}</label>{children}</div>);
}
export function Note({ children, kind, icon }: { children: ReactNode; kind?: 'info' | 'bad'; icon?: ReactNode }) {
  return (<div className={`note ${kind ?? ''}`}>{icon}<div>{children}</div></div>);
}
export const Skeleton = ({ h = 56, w = '100%' }: { h?: number; w?: string | number }) => <div className="skel" style={{ height: h, width: w, marginBottom: 12 }} />;

export function toast(msg: string) { window.dispatchEvent(new CustomEvent('app-toast', { detail: msg })); }
export function Toaster() {
  const [m, setM] = useState('');
  useEffect(() => { const h = (e: Event) => { setM((e as CustomEvent).detail); setTimeout(() => setM(''), 1800); }; window.addEventListener('app-toast', h); return () => window.removeEventListener('app-toast', h); }, []);
  return m ? <div className="toast" role="status">{m}</div> : null;
}
export function CopyBtn({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (<button className="copy" onClick={async () => { try { await navigator.clipboard.writeText(text); } catch { /* clipboard blocked */ } setDone(true); toast('Copied'); setTimeout(() => setDone(false), 1500); }}>
    {done ? <Check size={16} weight="bold" /> : <Copy size={16} weight="bold" />}{label && (done ? 'Copied' : label)}</button>);
}

export function Sheet({ children, onClose }: { children: ReactNode; onClose: () => void }) {
  return (<div className="scrim" onClick={onClose}><div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true"><div className="grab" />{children}</div></div>);
}

// Custom keypad: the OS keyboard never sees the PIN. onSubmit returns an error message, or null on success.
export function PinPrompt({ title, subtitle, onSubmit, onClose, inline }: { title: string; subtitle?: string; onSubmit: (pin: string) => Promise<string | null>; onClose: () => void; inline?: boolean }) {
  const [pin, setPin] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false); const [shake, setShake] = useState(false);
  const busyRef = useRef(false);
  async function press(d: string) {
    if (busyRef.current || pin.length >= 6) return;
    const next = pin + d; setPin(next); setErr('');
    if (next.length === 6) {
      busyRef.current = true; setBusy(true);
      const e = await onSubmit(next);
      busyRef.current = false; setBusy(false);
      if (e) { setErr(e); setPin(''); setShake(true); setTimeout(() => setShake(false), 400); }
    }
  }
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫'];
  const body = (<>
      <h3>{title}</h3><p className="sub">{subtitle ?? 'Enter your 6-digit PIN'}</p>
      <div className={`dots ${shake ? 'shake' : ''}`} aria-label={`${pin.length} of 6 digits entered`}>{Array.from({ length: 6 }, (_, i) => <span key={i} className={`dot ${i < pin.length ? 'f' : ''}`} />)}</div>
      <div className="perr" role="alert">{busy ? <CircleNotch size={20} className="spin" /> : err}</div>
      <div className="keys">{keys.map((k, i) => k === '' ? <span key={i} className="key ghost" /> :
        <button key={i} className="key" onClick={() => (k === '⌫' ? setPin((p) => p.slice(0, -1)) : press(k))} aria-label={k === '⌫' ? 'Delete' : k}>{k === '⌫' ? <Backspace size={26} /> : k}</button>)}</div>
  </>);
  return inline ? <div className="inline-pin">{body}</div> : <Sheet onClose={onClose}>{body}</Sheet>;
}
