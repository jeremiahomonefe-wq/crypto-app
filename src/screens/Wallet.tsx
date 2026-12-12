import { useEffect, useState } from 'react';
import { Gift, ArrowDown, ArrowUpRight, FileText, Bank, Headset, Eye, EyeSlash, CaretRight, Receipt } from '@phosphor-icons/react';
import { api, ok, fmtNgn } from '../lib/api';
import { Note, Skeleton, SRow } from '../lib/ui';
import { ActivityRow, visible, type Entry } from './parts';
import type { Open } from './nav';

export default function Wallet({ open, refreshKey }: { open: Open; refreshKey: number }) {
  const [bal, setBal] = useState<number | null>(null); const [rows, setRows] = useState<Entry[] | null>(null); const [pts, setPts] = useState<{ points: number; level: string } | null>(null); const [hide, setHide] = useState(false);
  useEffect(() => { (async () => {
    const [o, w, r] = await Promise.all([api.call('/api/wallet/overview'), api.call('/api/wallet/overview', { types: ['withdrawal', 'buy'] }), api.call('/api/account/rewards')]);
    if (ok(o)) setBal(o.data.balanceKobo); if (ok(w)) setRows(w.data.entries.filter(visible).slice(0, 5)); if (ok(r)) setPts({ points: r.data.points, level: r.data.level.name });
  })(); }, [refreshKey]);
  return (<>
    <h1 className="page-h">Wallet</h1>
    <div className="wcard"><div className="lab">Naira balance <button onClick={() => setHide(!hide)} aria-label={hide ? 'Show balance' : 'Hide balance'} style={{ verticalAlign: -3, marginLeft: 6 }}>{hide ? <EyeSlash size={17} /> : <Eye size={17} />}</button></div>
      {bal === null ? <Skeleton h={44} w="60%" /> : <div className="amt">{hide ? '₦ ••••••' : fmtNgn(bal)}</div>}
      <div className="two-btn"><button className="btn outline" onClick={() => open('deposit')}><ArrowDown size={20} weight="bold" />Top up</button><button className="btn" onClick={() => open('withdraw')}><ArrowUpRight size={20} weight="bold" />Withdraw</button></div></div>

    <div className="grp"><SRow icon={<Gift size={22} weight="duotone" />} title="Reward points" sub={pts ? `${pts.points.toLocaleString()} pts · ${pts.level}` : '…'} onClick={() => open('rewards')} /></div>
    <div className="two-btn" style={{ marginBottom: 16 }}><button className="btn outline" onClick={() => open('statement')}><FileText size={20} weight="bold" />Generate statement</button><button className="btn tint" onClick={() => open('accounts')}><Bank size={20} weight="bold" />Manage accounts</button></div>
    <Note kind="info" icon={<Headset size={22} weight="duotone" />}>Withdrawals are sent as soon as you approve them. Need help? <button className="link" onClick={() => open('support')}>Contact support</button>.</Note>

    <button className="sec-h" style={{ justifyContent: 'space-between', width: '100%' }} onClick={() => open('history', { filter: { types: ['withdrawal', 'buy'] } })}>Withdrawal history <span className="link" style={{ fontSize: 15, display: 'flex', alignItems: 'center', gap: 4 }}>See all <CaretRight size={14} weight="bold" /></span></button>
    {rows === null ? [0, 1, 2].map((i) => <Skeleton key={i} h={64} />) : rows.length === 0 ? <div className="empty"><div className="ic"><Receipt size={30} weight="duotone" /></div><b>No withdrawals yet</b>Money you send out will show up here.</div>
      : rows.map((e) => <ActivityRow key={e.id} e={e} onOpen={(id) => open('history', { txId: id })} />)}
  </>);
}
