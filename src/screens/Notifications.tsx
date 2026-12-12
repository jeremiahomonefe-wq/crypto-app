import { useEffect, useState } from 'react';
import { Bell, ArrowDown, ArrowUpRight, ArrowsClockwise, Plus, Gift, ShieldCheck, Headset, BellRinging, CheckCircle } from '@phosphor-icons/react';
import { api, ok, timeAgo } from '../lib/api';
import { Header, Skeleton } from '../lib/ui';
import type { Dest } from './nav';

const ICONS: Record<string, typeof Bell> = { deposit: ArrowDown, sell: ArrowsClockwise, withdraw: ArrowUpRight, buy: Plus, gift: Gift, shield: ShieldCheck, support: Headset, alert: BellRinging };
type Item = { id: number; title: string; body: string; tone: string; icon: string; unread: boolean; createdAt: string; page?: string };
export default function Notifications({ onBack, go }: { onBack: () => void; go: (d: Dest) => void }) {
  const [items, setItems] = useState<Item[] | null>(null); const [more, setMore] = useState(false);
  useEffect(() => { api.call('/api/notify/list').then((r) => { if (ok(r)) { setItems(r.data.items); setMore(r.data.more); if (r.data.items.some((i: Item) => i.unread)) api.call('/api/notify/read', { all: true }); } else setItems([]); }); }, []);
  async function loadMore() { const r = await api.call('/api/notify/list', { before: items![items!.length - 1].id }); if (ok(r)) { setItems([...items!, ...r.data.items]); setMore(r.data.more); } }
  return (<>
    <Header title="Notifications" onBack={onBack} />
    {items === null ? [0, 1, 2, 3].map((i) => <Skeleton key={i} h={72} />) : items.length === 0
      ? <div className="empty"><div className="ic"><CheckCircle size={30} weight="duotone" /></div><b>You're all caught up</b>Deposits, withdrawals and security alerts will appear here.</div>
      : items.map((n) => { const I = ICONS[n.icon] ?? Bell; return (
        <button key={n.id} className={`nitem ${n.unread ? 'unread' : ''}`} onClick={() => n.page && go(n.page as Dest)}>
          <span className={`ic ${n.tone}`}><I size={22} weight="bold" /></span><div><b>{n.title}</b><p>{n.body}</p><small>{timeAgo(n.createdAt)}</small></div></button>); })}
    {more && <button className="btn soft" style={{ marginTop: 14 }} onClick={loadMore}>Load more</button>}
  </>);
}
