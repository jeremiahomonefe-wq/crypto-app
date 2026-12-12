import { useEffect, useState } from 'react';
import { Receipt } from '@phosphor-icons/react';
import { api, ok } from '../lib/api';
import { Btn, Skeleton } from '../lib/ui';
import { ActivityRow, visible, type Entry } from './parts';

export default function Activity({ refreshKey }: { refreshKey: number }) {
  const [rows, setRows] = useState<Entry[]>([]); const [loading, setLoading] = useState(true); const [more, setMore] = useState(false); const [busy, setBusy] = useState(false);
  async function load(before?: number) {
    const r = await api.call('/api/wallet/overview', before ? { before } : {});
    if (ok(r)) { setRows((p) => (before ? [...p, ...r.data.entries] : r.data.entries)); setMore(r.data.entries.length === 20); }
    setLoading(false); setBusy(false);
  }
  useEffect(() => { setLoading(true); load(); }, [refreshKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const list = rows.filter(visible);
  return (<>
    <h1 style={{ fontSize: 30, letterSpacing: -.8, margin: '8px 0 14px' }}>Activity</h1>
    {loading ? [0, 1, 2, 3, 4].map((i) => <Skeleton key={i} h={64} />) : list.length === 0
      ? <div className="empty"><div className="ic"><Receipt size={30} weight="duotone" /></div><b>Nothing here yet</b>Your deposits, trades and withdrawals will show up here.</div>
      : list.map((e) => <ActivityRow key={e.id} e={e} />)}
    {more && <Btn variant="soft" busy={busy} onClick={() => { setBusy(true); load(rows[rows.length - 1].id); }}>Load more</Btn>}
  </>);
}
