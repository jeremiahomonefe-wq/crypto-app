import { db } from './db.js';
import { mailOn, sendMail } from './mail.js';
import { ngn, usd } from './fmt.js';

export type NKind = 'txn' | 'security' | 'support' | 'price_alert' | 'reward';
// Fire-and-forget: a failed notification must never break the action that caused it.
export async function notifyUser(userId: string, kind: NKind, data: Record<string, unknown>) {
  try { await db().from('notifications').insert({ user_id: userId, kind, data }); } catch { /* ignore */ }
  if (kind !== 'security' || !mailOn()) return;
  try {
    const email = (await db().auth.admin.getUserById(userId)).data.user?.email;
    const n = formatNotification({ id: 0, kind, data, created_at: new Date().toISOString(), read_at: null });
    if (email) await sendMail(email, n.title, n.body);
  } catch { /* ignore */ }
}

export type NRow = { id: number; kind: string; data: any; created_at: string; read_at: string | null };
export type Formatted = { id: number; title: string; body: string; tone: 'ok' | 'bad' | 'info' | 'warn'; icon: string; unread: boolean; createdAt: string; page?: string };

// The database stores structured facts; the words are built here so wording can change without a migration.
export function formatNotification(n: NRow): Formatted {
  const d = n.data ?? {}, m = d.meta ?? {};
  let title = 'Notification', body = '', tone: Formatted['tone'] = 'info', icon = 'bell', page: string | undefined;
  if (n.kind === 'txn') {
    const ok = d.status === 'completed'; tone = ok ? 'ok' : 'bad'; page = 'history';
    if (d.type === 'deposit') { title = 'Naira deposit received'; body = `${ngn(Number(m.amountKobo) || 0)} was added to your balance.`; icon = 'deposit'; }
    else if (d.type === 'sell') { title = 'Crypto sold'; body = `Your deposit was converted and ${ngn(Number(m.creditedKobo) || 0)} was added to your balance.`; icon = 'sell'; }
    else if (d.type === 'withdrawal') { icon = 'withdraw'; title = ok ? 'Withdrawal successful' : 'Withdrawal failed'; body = ok ? `${ngn(Number(m.amount) || 0)} is on its way to your bank.` : `${ngn(Number(m.amount) || 0)} was returned to your balance.`; }
    else if (d.type === 'buy') { icon = 'buy'; title = ok ? 'Crypto sent' : 'Purchase failed'; body = ok ? `${usd((Number(m.usd_cents) || 0) / 100)} of ${String(m.token ?? 'crypto')} was sent to your wallet.` : 'Your naira was refunded to your balance.'; }
  } else if (n.kind === 'reward') {
    title = 'Reward received'; tone = 'ok'; icon = 'gift'; page = 'rewards';
    body = `${ngn(Number(m.amountKobo) || 0)} ${m.kind === 'welcome' ? 'welcome bonus' : 'referral bonus'} was added to your balance.`;
  } else if (n.kind === 'security') {
    icon = 'shield'; page = 'security';
    const e = d.event;
    if (e === 'login') { title = 'New sign-in'; body = `${String(d.device ?? 'A device')} (${String(d.ip ?? 'unknown')}). If this was not you, change your password and sign out other devices.`; tone = 'warn'; }
    else if (e === 'pin_changed') { title = 'Transaction PIN changed'; body = 'For your safety, withdrawals and purchases pause for 24 hours after a PIN change.'; tone = 'warn'; }
    else if (e === 'pin_set') { title = 'Transaction PIN created'; body = 'Your PIN now approves withdrawals and purchases.'; tone = 'ok'; }
    else if (e === 'password_changed') { title = 'Password changed'; body = 'Your password was changed and other devices were signed out.'; tone = 'warn'; }
    else if (e === 'kyc_verified') { title = 'Identity verified'; body = 'You can now deposit, trade and withdraw.'; tone = 'ok'; page = 'home'; }
    else if (e === 'frozen') { title = 'Account on hold'; body = 'Withdrawals and purchases are paused. Contact support for help.'; tone = 'bad'; page = 'support'; }
    else if (e === 'unfrozen') { title = 'Account restored'; body = 'Your account is active again.'; tone = 'ok'; }
    else { title = 'Security update'; }
  } else if (n.kind === 'support') { title = 'Support replied'; body = String(d.subject ?? 'Your request').slice(0, 120); icon = 'support'; page = 'support'; }
  else if (n.kind === 'price_alert') {
    icon = 'alert'; page = 'alerts'; tone = 'info';
    title = `${String(d.symbol ?? 'Price')} price alert`; body = `${String(d.symbol ?? '')} is ${d.direction === 'below' ? 'below' : 'above'} ${usd(Number(d.target) || 0)} (now ${usd(Number(d.price) || 0)}).`;
  }
  return { id: n.id, title, body, tone, icon, unread: !n.read_at, createdAt: n.created_at, page };
}
