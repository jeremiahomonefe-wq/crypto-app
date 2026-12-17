import { useEffect, useState } from 'react';
import { Bell, Calculator, Gift, ArrowUpRight, ArrowDown, ArrowsClockwise, Plus, CaretRight, Eye, EyeSlash, Receipt, FileText, UsersThree, ArrowsLeftRight } from '@phosphor-icons/react';
import { api, ok, fmtNgn, fmtSigned } from '../lib/api';
import { Ring, Skeleton } from '../lib/ui';
import { ActivityRow, visible, txOf, type Entry } from './parts';
import type { Open } from './nav';

export default function Home({ open, refreshKey }: { open: Open; refreshKey: number }) {
  const [bal, setBal] = useState<number | null>(null); const [entries, setEntries] = useState<Entry[]>([]); const [hidden, setHidden] = useState(() => localStorage.getItem('hide-balance') === '1');
  const [loaded, setLoaded] = useState(false); const [unread, setUnread] = useState(0); const [setup, setSetup] = useState<{ percent: number } | null>(null); const [invite, setInvite] = useState<{ referrerKobo: number } | null>(null);
  useEffect(() => {
    let live = true;
    (async () => {
      const [o, n, s, r] = await Promise.all([api.call('/api/wallet/overview'), api.call('/api/notify/summary'), api.call('/api/account/setup'), api.call('/api/account/rewards')]);
      if (!live) return;
      if (ok(o)) { setBal(o.data.balanceKobo); setEntries(o.data.entries); }
      if (ok(n)) setUnread(n.data.unread); if (ok(s)) setSetup(s.data);
      if (ok(r) && r.data.referral.program.enabled) setInvite({ referrerKobo: r.data.referral.program.referrerKobo });
      setLoaded(true);
    })();
    return () => { live = false; };
  }, [refreshKey]);
  const toggle = () => { const v = !hidden; setHidden(v); try { localStorage.setItem('hide-balance', v ? '1' : '0'); } catch { /* ignore */ } };

  const list = entries.filter(visible);
  const midnight = new Date(); midnight.setHours(0, 0, 0, 0);
  const today = list.filter((e) => new Date(e.created_at) >= midnight && txOf(e).status !== 'failed').reduce((n, e) => n + e.amount, 0);
  const [whole, kobo] = bal === null ? ['', ''] : fmtNgn(bal).split('.');
  const tiles: [string, typeof ArrowUpRight, () => void, boolean?][] = [
    ['Sell', ArrowsClockwise, () => open('sell'), true], ['Buy', Plus, () => open('buy')], ['Convert', Calculator, () => open('converter')],
    ['Top up', ArrowDown, () => open('deposit')], ['Withdraw', ArrowUpRight, () => open('withdraw')], ['Statement', FileText, () => open('statement')]];

  return (<>
    <div className="topbar">
      <button className="mini-btn" onClick={() => open('notifications')} aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}><Bell size={20} />{unread > 0 && <span className="dot-badge" />}</button>
      <button className="mini-btn" onClick={() => open('converter')} aria-label="Crypto converter"><Calculator size={20} /></button>
      <button className="mini-btn" onClick={() => open('rewards')} aria-label="Rewards and referrals"><Gift size={20} /></button>
    </div>

    <div className="home-grid">
      <div>
        {setup && setup.percent < 100 && (
          <button className="setup" onClick={() => open('setup')}>
            <span><b>Complete account setup</b><span className="sub">Finish setup to unlock the full experience.</span></span>
            <Ring percent={setup.percent} />
          </button>)}

        <div className="hero-blue">
        <div className="bal-label">Naira balance <button onClick={toggle} aria-label={hidden ? 'Show balance' : 'Hide balance'}>{hidden ? <EyeSlash size={18} /> : <Eye size={18} />}</button></div>
        {bal === null ? <Skeleton h={58} w="62%" /> : <div className={`bal ${whole.length > 10 ? 'long' : ''}`}>{hidden ? '₦ ••••••' : <>{whole}<small>.{kobo}</small></>}</div>}
        {bal !== null && (today === 0
          ? <div className="delta mut" style={{ fontSize: 16, fontWeight: 500 }}>No activity today</div>
          : <div className={`delta ${today > 0 ? 'pos' : 'neg'}`}><svg width="16" height="14" viewBox="0 0 16 14" aria-hidden><path d={today > 0 ? 'M8 1l7 12H1z' : 'M8 13L1 1h14z'} fill="currentColor" /></svg>{hidden ? '••••' : fmtSigned(today).replace('+', '')} <span className="mut" style={{ fontWeight: 500, fontSize: 15 }}>today</span></div>)}
        </div>

        <div className="actions six">{tiles.map(([label, I, fn, primary]) => (
          <button key={label} className={`action ${primary ? 'primary' : ''}`} onClick={fn}><span className="tile"><I size={28} weight="bold" /></span>{label}</button>))}</div>

        {invite && (<button className="invite" onClick={() => open('rewards')}><span className="ico"><UsersThree size={26} weight="duotone" /></span>
          <span><b>Invite &amp; Earn</b><span className="sub">Refer a friend and get {fmtNgn(invite.referrerKobo)}</span></span><CaretRight size={18} weight="bold" /></button>)}
      </div>

      <section className="home-side">
        <button className="sec-h" onClick={() => open('history')}>Transaction history <CaretRight size={18} weight="bold" /></button>
        {!loaded ? [0, 1, 2].map((i) => <Skeleton key={i} h={64} />) : list.length === 0 ? (
          <div className="empty"><div className="ic"><Receipt size={30} weight="duotone" /></div><b>No transactions yet</b>Top up or sell crypto to get started.</div>
        ) : list.slice(0, 6).map((e) => <ActivityRow key={e.id} e={e} onOpen={(id) => open('history', { txId: id })} />)}
      </section>
    </div>
  </>);
}
export { ArrowsLeftRight };
