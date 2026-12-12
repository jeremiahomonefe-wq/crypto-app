import { useState } from 'react';
import { UsersThree, Trophy, GraduationCap, Palette, ChartLineUp, BellRinging, Calculator, GearSix, Check, IdentificationCard, LockKey, Bank, ArrowDown, CurrencyCircleDollar, At } from '@phosphor-icons/react';
import { api, ok } from '../lib/api';
import { Btn, Ring, Sheet } from '../lib/ui';
import { useEffect } from 'react';
import type { Dest, Open } from './nav';

const FAVS: [string, string, typeof Trophy, Dest][] = [
  ['referrals', 'Referrals', UsersThree, 'rewards'], ['rewards', 'Rewards', Trophy, 'rewards'], ['learn', 'Learn', GraduationCap, 'learn'], ['theme', 'Theme', Palette, 'preferences'],
  ['insights', 'Crypto Insights', ChartLineUp, 'insights'], ['alerts', 'Price Alert', BellRinging, 'alerts'], ['converter', 'Crypto Converter', Calculator, 'converter']];

// The centre-button sheet. "Manage" lets people hide what they never use (kept on this device).
export function Favourites({ onClose, open }: { onClose: () => void; open: Open }) {
  const [manage, setManage] = useState(false); const [hidden, setHidden] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem('fav-hidden') ?? '[]'); } catch { return []; } });
  const save = (h: string[]) => { setHidden(h); try { localStorage.setItem('fav-hidden', JSON.stringify(h)); } catch { /* ignore */ } };
  const shown = manage ? FAVS : FAVS.filter(([k]) => !hidden.includes(k));
  return (<Sheet onClose={onClose}>
    <div className="row" style={{ justifyContent: 'space-between', margin: '2px 0 8px' }}><h3 style={{ margin: 0, textAlign: 'left' }}>Favourites</h3>
      <button className="pillb" onClick={() => setManage(!manage)}>{manage ? <><Check size={16} weight="bold" />Done</> : <><GearSix size={16} weight="bold" />Manage</>}</button></div>
    <div className="fav">{shown.map(([k, label, I, dest]) => {
      const off = hidden.includes(k);
      return (<button key={k} style={{ opacity: manage && off ? 0.4 : 1 }} onClick={() => (manage ? save(off ? hidden.filter((x) => x !== k) : [...hidden, k]) : (onClose(), open(dest)))} aria-pressed={manage ? !off : undefined}>
        <span className="fi"><I size={24} weight="duotone" /></span>{label}{manage && <span style={{ position: 'absolute', top: 6, right: 12 }}>{off ? '' : <Check size={14} weight="bold" color="var(--pos)" />}</span>}</button>); })}</div>
    {manage && <p className="mut-sm center">Tap an item to show or hide it.</p>}
  </Sheet>);
}

type Step = { key: string; label: string; done: boolean; action?: string };
const ICON: Record<string, typeof Bank> = { identity: IdentificationCard, pin: LockKey, bank: Bank, deposit: ArrowDown, address: CurrencyCircleDollar, username: At };
export function SetupSheet({ onClose, open }: { onClose: () => void; open: Open }) {
  const [d, setD] = useState<{ steps: Step[]; percent: number } | null>(null); useEffect(() => { api.call('/api/account/setup').then((r) => ok(r) && setD(r.data)); }, []);
  const next = d?.steps.find((s) => !s.done && s.action);
  return (<Sheet onClose={onClose}><h3>Complete account setup</h3><p className="sub">Finish these to unlock the full experience</p>
    {d && (<><div style={{ display: 'grid', placeItems: 'center', margin: '0 0 8px' }}><Ring percent={d.percent} size={86} stroke={9} color="var(--brand)" track="var(--tile)" /></div>
      <div className="grp">{d.steps.map((s) => { const I = ICON[s.key] ?? Check; return (<div className="srow" key={s.key}><span className="ic" style={s.done ? { background: 'var(--pos-soft)', color: 'var(--pos)' } : undefined}>{s.done ? <Check size={22} weight="bold" /> : <I size={22} weight="duotone" />}</span>
        <div className="t" style={s.done ? { color: 'var(--mut)', textDecoration: 'line-through' } : undefined}>{s.label}</div>
        {!s.done && s.action && <button className="link" style={{ marginLeft: 'auto' }} onClick={() => { onClose(); open(s.action === 'profile' ? 'edit-profile' : (s.action as Dest)); }}>Do it</button>}</div>); })}</div>
      {next && <Btn onClick={() => { onClose(); open(next.action === 'profile' ? 'edit-profile' : (next.action as Dest)); }}>Continue setup</Btn>}</>)}</Sheet>);
}
