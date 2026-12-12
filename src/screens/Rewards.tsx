import { useEffect, useState } from 'react';
import { Gift, Trophy, UsersThree, ShareNetwork, CheckCircle } from '@phosphor-icons/react';
import { api, ok, fmtNgn } from '../lib/api';
import { CopyBtn, Header, Note, Skeleton } from '../lib/ui';

export default function Rewards({ onBack }: { onBack: () => void }) {
  const [d, setD] = useState<any>(null); useEffect(() => { api.call('/api/account/rewards').then((r) => ok(r) && setD(r.data)); }, []);
  if (!d) return <><Header title="Rewards" onBack={onBack} /><Skeleton h={150} /><Skeleton h={220} /></>;
  const pr = d.referral.program, share = () => navigator.share?.({ title: 'Join me', text: `Use my code ${d.referral.code}`, url: d.referral.link }).catch(() => undefined);
  return (<>
    <Header title="Rewards" onBack={onBack} />
    <div className="card"><div className="row" style={{ justifyContent: 'space-between' }}><div><div className="mut-sm">Current level</div><div style={{ fontSize: 26, fontWeight: 800, letterSpacing: -.5 }}>Level {d.level.level} · {d.level.name}</div></div><span className="lvl"><Trophy size={16} weight="fill" />{d.points.toLocaleString()} pts</span></div>
      <div className="bar" style={{ margin: '14px 0 8px' }}><i style={{ width: `${Math.round(d.progress * 100)}%` }} /></div>
      <div className="mut-sm">{d.next ? `${d.next.toNext.toLocaleString()} more points to reach ${d.next.name}` : 'You have reached the highest level.'}</div>
      <p className="mut-sm" style={{ margin: '10px 0 0' }}>You earn 1 point for every ₦1,000 you sell or buy. Deposits and withdrawals don't count.</p></div>

    <div className="sect">What each level unlocks</div>
    <div className="grp">{d.benefits.map((b: any) => (<div className="srow" key={b.level} style={b.level === d.level.level ? { background: 'var(--brand-soft)', margin: '0 -16px', padding: '14px 16px' } : undefined}>
      <span className="ic">{b.level === d.level.level ? <CheckCircle size={22} weight="fill" /> : <Trophy size={22} weight="duotone" />}</span><div><div className="t">Level {b.level} · {b.name}</div><div className="s">From {b.minPoints.toLocaleString()} points</div></div>
      <div style={{ marginLeft: 'auto', textAlign: 'right' }}><div className="s">Daily withdrawals</div><b>{fmtNgn(b.withdrawDailyKobo)}</b></div></div>))}</div>

    <div className="sect">Invite &amp; earn</div>
    <div className="card"><div className="row" style={{ gap: 12, marginBottom: 10 }}><span className="ic" style={{ width: 46, height: 46, borderRadius: 14, background: 'var(--brand-soft)', color: 'var(--brand)', display: 'grid', placeItems: 'center' }}><UsersThree size={26} weight="duotone" /></span>
      <div><b style={{ fontSize: 17 }}>{pr.enabled ? `Earn ${fmtNgn(pr.referrerKobo)} per friend` : 'Invite your friends'}</b><div className="mut-sm">{pr.enabled ? `When they verify and trade ${fmtNgn(pr.minVolumeKobo)}${pr.refereeKobo > 0 ? `, they get ${fmtNgn(pr.refereeKobo)} too` : ''}.` : 'Share your code. Referral rewards are not active yet.'}</div></div></div>
      <div className="kv"><span>Your code</span><span><b style={{ letterSpacing: 2 }}>{d.referral.code}</b><CopyBtn text={d.referral.code} label="" /></span></div>
      <div className="kv"><span>Your link</span><span><span className="mono">{d.referral.link.replace(/^https?:\/\//, '').slice(0, 26)}…</span><CopyBtn text={d.referral.link} label="" /></span></div>
      {'share' in navigator && <button className="link-btn" onClick={share}><ShareNetwork size={20} weight="bold" />Share invite</button>}
      <div className="stats" style={{ marginTop: 16, marginBottom: 0 }}><div className="statc"><span>Friends joined</span><b>{d.referral.referred}</b></div><div className="statc"><span>Rewarded</span><b>{d.referral.rewarded}</b></div><div className="statc"><span>You earned</span><b>{fmtNgn(d.referral.earnedKobo)}</b></div></div></div>
    <Note kind="info" icon={<Gift size={22} weight="duotone" />}>Rewards are paid once per friend, after they pass identity verification and complete real trades. One person can only hold one verified account.</Note>
  </>);
}
