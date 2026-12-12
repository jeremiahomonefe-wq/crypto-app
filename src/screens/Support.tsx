import { useEffect, useState } from 'react';
import { Headset, EnvelopeSimple, WhatsappLogo, PaperPlaneTilt, Lightbulb, Plus, CheckCircle, WarningCircle } from '@phosphor-icons/react';
import { api, ok, errText, timeAgo } from '../lib/api';
import { Btn, Field, Header, Note, Skeleton } from '../lib/ui';

type Mode = 'support' | 'suggestion' | 'account_deletion';
const COPY: Record<Mode, { title: string; lead: string; subj: string; msg: string; cta: string }> = {
  support: { title: 'Help & support', lead: 'Tell us what happened and we will reply here.', subj: 'What do you need help with?', msg: 'Describe the problem. Include amounts, times and transaction references where you can. Never share your PIN or password.', cta: 'Send message' },
  suggestion: { title: 'Suggestions box', lead: 'Ideas make this better. Tell us what to build or fix.', subj: 'Your idea in a few words', msg: 'Tell us more', cta: 'Send suggestion' },
  account_deletion: { title: 'Delete account', lead: 'Closing your account needs your balance to be zero. Our team will review your request and confirm by reply.', subj: 'Account deletion request', msg: 'Tell us why you are leaving (optional details).', cta: 'Request deletion' },
};
export default function Support({ onBack, mode = 'support' }: { onBack: () => void; mode?: Mode }) {
  const c = COPY[mode]; const [view, setView] = useState<'list' | 'new' | { id: string }>(mode === 'support' ? 'list' : 'new');
  const [tickets, setTickets] = useState<any[] | null>(null); const [info, setInfo] = useState<any>(null);
  const [subject, setSubject] = useState(mode === 'account_deletion' ? 'Account deletion request' : ''); const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false); const [err, setErr] = useState(''); const [sent, setSent] = useState(false);
  const load = () => api.call('/api/support/list').then((r) => ok(r) && setTickets(r.data.tickets));
  useEffect(() => { load(); api.call('/api/support/info').then((r) => ok(r) && setInfo(r.data)); }, []);
  async function send() { setBusy(true); setErr(''); const r = await api.call('/api/support/create', { category: mode, subject, message: msg }); setBusy(false); if (!ok(r)) return setErr(errText(r.data?.error)); setSent(true); setMsg(''); load(); if (mode === 'support') setView({ id: r.data.id }); }
  if (typeof view === 'object') return <Thread id={view.id} onBack={() => { setView('list'); load(); }} />;
  if (view === 'new') return (<>
    <Header title={c.title} onBack={mode === 'support' ? () => { setView('list'); setSent(false); } : onBack} />
    {sent && mode !== 'support' ? <Note kind="info" icon={<CheckCircle size={22} weight="duotone" />}>Thank you. We got your message and will respond here if needed.</Note> : (<>
      <p className="lead">{c.lead}</p>
      {mode !== 'account_deletion' && <Field label="Subject"><input className="input" style={{ fontSize: 17 }} maxLength={120} value={subject} onChange={(e) => setSubject(e.target.value)} placeholder={c.subj} /></Field>}
      <Field label="Message"><textarea className="input" maxLength={1500} value={msg} onChange={(e) => setMsg(e.target.value)} placeholder={c.msg} /></Field>
      <div className="mut-sm" style={{ margin: '-8px 0 14px', textAlign: 'right' }}>{msg.length}/1500</div>
      {err && <Note kind="bad" icon={<WarningCircle size={22} weight="duotone" />}>{err}</Note>}
      <Btn busy={busy} disabled={subject.trim().length < 3 || msg.trim().length < 1} onClick={send}>{mode === 'suggestion' ? <Lightbulb size={20} weight="bold" /> : <PaperPlaneTilt size={20} weight="bold" />}{c.cta}</Btn></>)}
  </>);
  return (<>
    <Header title={c.title} onBack={onBack} />
    <div className="grp">
      {info?.email && <a className="srow" href={`mailto:${info.email}`} style={{ color: 'inherit', textDecoration: 'none' }}><span className="ic"><EnvelopeSimple size={22} weight="duotone" /></span><div><div className="t">Email us</div><div className="s">{info.email}</div></div></a>}
      {info?.whatsapp && <a className="srow" href={`https://wa.me/${String(info.whatsapp).replace(/\D/g, '')}`} target="_blank" rel="noopener noreferrer" style={{ color: 'inherit', textDecoration: 'none' }}><span className="ic"><WhatsappLogo size={22} weight="duotone" /></span><div><div className="t">WhatsApp</div><div className="s">{info.hours ?? 'Chat with us'}</div></div></a>}
      <button className="srow" onClick={() => { setSent(false); setView('new'); }}><span className="ic"><Plus size={22} weight="bold" /></span><div><div className="t">Send a message</div><div className="s">We reply inside the app and notify you</div></div></button></div>
    <div className="sect">Your conversations</div>
    {tickets === null ? <Skeleton h={60} /> : tickets.length === 0 ? <div className="empty"><div className="ic"><Headset size={30} weight="duotone" /></div><b>No conversations yet</b>Send us a message and we'll reply here.</div> : tickets.map((t) => (
      <button key={t.id} className="item" onClick={() => setView({ id: t.id })}><span className="ic"><Headset size={22} weight="duotone" /></span><div style={{ minWidth: 0 }}><div className="t" style={{ fontSize: 16.5 }}>{t.subject}</div><div className="s">{timeAgo(t.updated_at)}</div></div>
        <div className="r"><span className={`chip ${t.status === 'closed' ? 'bad' : ''}`} style={t.status === 'answered' ? { background: 'var(--pos-soft)', color: 'var(--pos)' } : undefined}>{t.status === 'answered' ? 'Replied' : t.status === 'closed' ? 'Closed' : 'Open'}</span></div></button>))}
  </>);
}

function Thread({ id, onBack }: { id: string; onBack: () => void }) {
  const [d, setD] = useState<any>(null); const [text, setText] = useState(''); const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const load = () => api.call('/api/support/thread', { id }).then((r) => ok(r) && setD(r.data)); useEffect(() => { load(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  async function reply() { setBusy(true); setErr(''); const r = await api.call('/api/support/reply', { id, message: text }); setBusy(false); if (!ok(r)) return setErr(errText(r.data?.error)); setText(''); load(); }
  if (!d) return <><Header title="Conversation" onBack={onBack} /><Skeleton h={120} /></>;
  return (<><Header title={d.ticket.subject.slice(0, 28)} onBack={onBack} />
    <div className="msgs">{d.messages.map((m: any) => <div key={m.id} className={`msg ${m.author === 'user' ? 'me' : ''}`}>{m.body}<small>{m.author === 'user' ? 'You' : 'Support'} · {timeAgo(m.created_at)}</small></div>)}</div>
    {d.ticket.status === 'closed' ? <Note kind="info">This conversation is closed. Send a new message if you still need help.</Note> : (<>
      <textarea className="input" style={{ height: 90 }} maxLength={1500} value={text} onChange={(e) => setText(e.target.value)} placeholder="Write a reply" />{err && <Note kind="bad">{err}</Note>}<div className="spacer" />
      <Btn busy={busy} disabled={!text.trim()} onClick={reply}><PaperPlaneTilt size={20} weight="bold" />Send</Btn></>)}</>);
}
