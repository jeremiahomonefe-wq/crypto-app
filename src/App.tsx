import { useCallback, useEffect, useState } from 'react';
import { House, Wallet as WalletIcon, Coins, ClockCounterClockwise, UserCircle, SquaresFour, CircleNotch, WifiSlash, ChatCircleDots, Bell, Gift, Calculator, GraduationCap, ChartLineUp, BellRinging } from '@phosphor-icons/react';
import { api, ok, DEMO } from './lib/api';
import { Btn, Toaster } from './lib/ui';
import Auth from './screens/Auth';
import Kyc from './screens/Kyc';
import PinSetup from './screens/PinSetup';
import Home from './screens/Home';
import WalletTab from './screens/Wallet';
import History from './screens/History';
import Assets from './screens/Assets';
import Profile, { EditProfile, AccountSettings, CryptoSettings, Security, Preferences, Others } from './screens/Profile';
import Deposit from './screens/Deposit';
import Buy from './screens/Buy';
import Withdraw from './screens/Withdraw';
import Notifications from './screens/Notifications';
import Statement from './screens/Statement';
import ManageAccounts from './screens/ManageAccounts';
import { Converter, Insights, Alerts } from './screens/Tools';
import Rewards from './screens/Rewards';
import Learn from './screens/Learn';
import Support from './screens/Support';
import { Favourites, SetupSheet } from './screens/Sheets';
import { ConfirmEmail, ResetPassword } from './screens/AuthLinks';
import { isTab, type Dest, type HistoryFilter, type Open, type Page, type Tab } from './screens/nav';

const Splash = () => <div className="app" style={{ display: 'grid', placeItems: 'center' }}><CircleNotch size={36} weight="bold" className="spin mut" /></div>;
const BAR: [Tab, string, typeof House][] = [['home', 'Home', House], ['wallet', 'Wallet', WalletIcon], ['history', 'History', ClockCounterClockwise], ['profile', 'Profile', UserCircle]];

function Authed({ onExpired }: { onExpired: () => void }) {
  const [gate, setGate] = useState<'loading' | 'kyc' | 'pin' | 'ready' | 'offline'>('loading');
  const [tab, setTab] = useState<Tab>('home'); const [page, setPage] = useState<Page | null>(null);
  const [txId, setTxId] = useState<number | null>(null); const [filter, setFilter] = useState<HistoryFilter | undefined>(); const [refresh, setRefresh] = useState(0);
  const [favs, setFavs] = useState(false); const [setup, setSetup] = useState(false);

  const check = useCallback(async () => {
    setGate('loading');
    const k = await api.call('/api/kyc/status');
    if (!ok(k)) { if (k.status === 401) return onExpired(); return setGate('offline'); }
    if (k.data.status !== 'verified') return setGate('kyc');
    const p = await api.call('/api/pin/status');
    setGate(ok(p) ? (p.data.hasPin ? 'ready' : 'pin') : 'offline');
  }, [onExpired]);
  useEffect(() => { check(); }, [check]);

  // One doorway for the whole app: tabs switch the bar, pages open over the content.
  const open: Open = useCallback((d: Dest, o) => {
    setTxId(o?.txId ?? null); setFilter(o?.filter);
    if (d === 'setup') return setSetup(true);
    if (d === 'sell') { setPage(null); return setTab('assets'); }
    if (isTab(d)) { setPage(null); return setTab(d); }
    setPage(d);
  }, []);
  const back = (changed = false) => { setPage(null); if (changed) setRefresh((n) => n + 1); };

  if (gate === 'loading') return <Splash />;
  if (gate === 'offline') return (<div className="app flow center" style={{ paddingTop: '22vh' }}><div className="empty"><div className="ic"><WifiSlash size={30} weight="duotone" /></div><b>Can't reach the server</b>Check your connection and try again.</div><Btn onClick={check}>Try again</Btn></div>);
  if (gate === 'kyc') return <Kyc onDone={check} />;
  if (gate === 'pin') return <PinSetup onDone={check} />;

  const NARROW: Page[] = ['deposit', 'buy', 'withdraw'];                       // money flows stay in a narrow centred column
  const body = (() => {
    switch (page) {
      case 'deposit': return <Deposit onClose={() => back()} />;
      case 'buy': return <Buy onClose={() => back()} onDone={() => back(true)} />;
      case 'withdraw': return <Withdraw onClose={() => back()} onDone={() => back(true)} />;
      case 'notifications': return <Notifications onBack={() => back()} go={(d) => open(d)} />;
      case 'statement': return <Statement onBack={() => back()} />;
      case 'accounts': return <ManageAccounts onBack={() => back()} />;
      case 'converter': return <Converter onBack={() => back()} />;
      case 'insights': return <Insights onBack={() => back()} />;
      case 'alerts': return <Alerts onBack={() => back()} />;
      case 'rewards': return <Rewards onBack={() => back()} />;
      case 'learn': return <Learn onBack={() => back()} />;
      case 'support': return <Support onBack={() => back()} />;
      case 'suggestions': return <Support onBack={() => back()} mode="suggestion" />;
      case 'edit-profile': return <EditProfile onBack={() => back()} />;
      case 'account-settings': return <AccountSettings onBack={() => back()} open={open} />;
      case 'crypto-settings': return <CryptoSettings onBack={() => back()} open={open} />;
      case 'security': return <Security onBack={() => back()} />;
      case 'preferences': return <Preferences onBack={() => back()} />;
      case 'others': return <Others onBack={() => back()} open={open} />;
      default: return null;
    }
  })();
  const SIDE: [Tab, string, typeof House][] = [['home', 'Home', House], ['wallet', 'Wallet', WalletIcon], ['assets', 'Assets', Coins], ['history', 'Transaction history', ClockCounterClockwise]];
  const QUICK: [Dest, string, typeof Bell][] = [['notifications', 'Notifications', Bell], ['converter', 'Converter', Calculator], ['insights', 'Insights', ChartLineUp], ['alerts', 'Price alerts', BellRinging], ['rewards', 'Rewards', Gift], ['learn', 'Learn', GraduationCap]];

  return (
    <div className="shell">
      <aside className="sidebar" aria-label="Main">
        <div className="brand"><span><WalletIcon size={20} weight="fill" /></span>Wallet</div>
        {SIDE.map(([k, label, I]) => <button key={k} className={`sn ${!page && tab === k ? 'on' : ''}`} onClick={() => open(k)}><I size={24} weight={!page && tab === k ? 'fill' : 'regular'} />{label}</button>)}
        <div className="qa">Tools</div>
        {QUICK.map(([k, label, I]) => <button key={k} className={`sn ${page === k ? 'on' : ''}`} onClick={() => open(k)}><I size={22} weight="regular" />{label}</button>)}
        <div className="grow" />
        <button className={`sn ${!page && tab === 'profile' ? 'on' : ''}`} onClick={() => open('profile')}><UserCircle size={24} weight={!page && tab === 'profile' ? 'fill' : 'regular'} />Profile</button>
      </aside>

      <div className="content">
        {page ? <div className={`app ${NARROW.includes(page) ? 'flow' : 'page'}`}>{body}</div> : (
          <main className="app">
            {tab === 'home' && <Home open={open} refreshKey={refresh} />}
            {tab === 'wallet' && <div className="wallet-page"><WalletTab open={open} refreshKey={refresh} /></div>}
            {tab === 'assets' && <Assets onOpenTx={(id) => open('history', { txId: id })} />}
            {tab === 'history' && <History key={`${txId}-${JSON.stringify(filter)}`} refreshKey={refresh} initialId={txId} initialFilter={filter} onClear={() => setTxId(null)} />}
            {tab === 'profile' && <Profile open={open} />}
          </main>)}
      </div>

      {!(page && (NARROW.includes(page) || page === 'support' || page === 'suggestions')) && <button className="fab" onClick={() => open('support')} aria-label="Help and support"><ChatCircleDots size={26} weight="fill" /></button>}

      {/* phones and tablets: floating bar, a title under every icon, and the Favourites button */}
      <nav className="nav" aria-label="Main"><div className="nav-in">
        <div className="pill">{BAR.map(([k, label, I]) => <button key={k} className={!page && tab === k ? 'on' : ''} onClick={() => open(k)} aria-label={label}><I size={24} weight={!page && tab === k ? 'fill' : 'regular'} />{label}</button>)}</div>
        <button className="circle" onClick={() => setFavs(true)} aria-label="Favourites"><SquaresFour size={25} weight="fill" />Favourites</button>
      </div></nav>

      {favs && <Favourites onClose={() => setFavs(false)} open={open} />}
      {setup && <SetupSheet onClose={() => setSetup(false)} open={open} />}
      <Toaster />
    </div>
  );
}

// Demo-only: ?screen=auth|kyc|pin previews the pre-login screens (removed from production builds).
const forced = DEMO ? new URLSearchParams(location.search).get('screen') : null;
// A referral link (?ref=CODE) is remembered for sign-up. The server validates it; it grants nothing by itself.
try { const r = new URLSearchParams(location.search).get('ref'); if (r && /^[A-Za-z0-9]{6,10}$/.test(r)) sessionStorage.setItem('ref', r); } catch { /* ignore */ }

export default function App() {
  const [session, setSession] = useState<boolean | null>(DEMO ? true : null);
  const check = useCallback(() => { api.call('/api/auth/me').then((r) => setSession(ok(r)), () => setSession(false)); }, []);
  useEffect(() => { if (!DEMO) check(); }, [check]);
  if (forced === 'auth') return <Auth onSignedIn={() => {}} />;
  if (forced === 'kyc') return <Kyc onDone={() => {}} />;
  if (forced === 'pin') return <PinSetup onDone={() => {}} />;
  const tokenHash = new URLSearchParams(location.search).get('token_hash');
  if (tokenHash && location.pathname === '/auth/reset') return <ResetPassword tokenHash={tokenHash} onDone={() => { location.href = '/'; }} />;
  if (tokenHash && location.pathname === '/auth/confirm') return <ConfirmEmail tokenHash={tokenHash} onDone={() => { location.href = '/'; }} />;
  return session === null ? <Splash /> : session ? <Authed onExpired={() => setSession(false)} /> : <Auth onSignedIn={() => { setSession(null); check(); }} />;
}
