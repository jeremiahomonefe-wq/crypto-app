import { useEffect, useState } from 'react';
import { CheckCircle, XCircle, CircleNotch } from '@phosphor-icons/react';
import { api, ok } from '../lib/api';
import { Btn } from '../lib/ui';

// Polls an order until it settles. 'pending' on the server can mean "waiting for provider": keep the user informed.
export function StatusView({ path, id, copy, onDone }: { path: string; id: string; copy: { done: [string, string]; fail: [string, string]; wait: [string, string] }; onDone: () => void }) {
  const [st, setSt] = useState('pending');
  useEffect(() => {
    let n = 0, live = true;
    const t = setInterval(async () => {
      const r = await api.call(path, { id });
      if (!live) return; if (ok(r)) setSt(r.data.status);
      if (++n > 40 || (ok(r) && ['completed', 'failed'].includes(r.data.status))) clearInterval(t);
    }, 3000);
    return () => { live = false; clearInterval(t); };
  }, [path, id]);
  const done = st === 'completed', fail = st === 'failed';
  const [h, p] = done ? copy.done : fail ? copy.fail : copy.wait;
  return (
    <div className="status">
      <div className="big" style={{ background: done ? 'var(--pos-soft)' : fail ? 'var(--neg-soft)' : 'var(--brand-soft)', color: done ? 'var(--pos)' : fail ? 'var(--neg)' : 'var(--brand)' }}>
        {done ? <CheckCircle size={54} weight="fill" /> : fail ? <XCircle size={54} weight="fill" /> : <CircleNotch size={48} weight="bold" className="spin" />}
      </div>
      <h2>{h}</h2><p>{p}</p><div className="spacer" /><div style={{ width: '100%', marginTop: 24 }}><Btn variant={done || fail ? undefined : 'soft'} onClick={onDone}>{done || fail ? 'Done' : 'Back to wallet'}</Btn></div>
    </div>
  );
}
export const PIN_RETRY = new Set(['wrong_pin']);
