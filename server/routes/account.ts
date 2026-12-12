import { Hono } from 'hono';
import { db } from '../db.js';
import { requireAuth } from '../auth.js';
import type { AppEnv } from '../session.js';
import { currentHash, revokeUserSessions, currentRaw } from '../sessions.js';
import { levelFor, levels, pointsOf } from '../levels.js';
import { parseUa, maskIp } from '../device.js';
import { userEmail } from '../supa-auth.js';
import { allow } from '../ratelimit.js';
import { usernameOk } from '../validate.js';

export const account = new Hono<AppEnv>();
account.use('*', requireAuth);

export const referralProgram = () => {
  const bonus = Number(process.env.REFERRAL_BONUS_KOBO ?? 0);
  return { enabled: bonus > 0, referrerKobo: bonus, refereeKobo: Number(process.env.REFERRAL_WELCOME_KOBO ?? 0), minVolumeKobo: Number(process.env.REFERRAL_MIN_VOLUME_KOBO ?? 50_000_000) };
};
const levelInfo = async (uid: string) => {
  const { data } = await db().rpc('user_volume', { p_user: uid });
  const volume = Number(data ?? 0), points = pointsOf(volume);
  return { volume, points, ...levelFor(points) };
};

// The "Complete account setup" checklist. Identity + PIN are required to reach the app, the rest are optional.
account.post('/setup', async (c) => {
  const uid = c.get('uid'); const sb = db();
  const [p, sec, banks, addrs, tx] = await Promise.all([
    sb.from('profiles').select('kyc_status,username').eq('id', uid).single(),
    sb.from('user_security').select('pin_hash').eq('user_id', uid).maybeSingle(),
    sb.from('bank_accounts').select('id', { count: 'exact', head: true }).eq('user_id', uid).is('deleted_at', null),
    sb.from('crypto_destinations').select('id', { count: 'exact', head: true }).eq('user_id', uid).is('deleted_at', null),
    sb.from('transactions').select('id').eq('user_id', uid).in('type', ['deposit', 'sell']).eq('status', 'completed').limit(1),
  ]);
  const steps = [
    { key: 'identity', label: 'Verify your identity', done: p.data?.kyc_status === 'verified' },
    { key: 'pin', label: 'Create your transaction PIN', done: !!sec.data?.pin_hash },
    { key: 'bank', label: 'Add a payout bank account', done: (banks.count ?? 0) > 0, action: 'accounts' },
    { key: 'deposit', label: 'Make your first deposit', done: (tx.data?.length ?? 0) > 0, action: 'deposit' },
    { key: 'address', label: 'Save a crypto address', done: (addrs.count ?? 0) > 0, action: 'accounts' },
    { key: 'username', label: 'Claim your username', done: !!p.data?.username, action: 'profile' },
  ];
  return c.json({ steps, percent: Math.round((steps.filter((s) => s.done).length / steps.length) * 100) });
});

account.post('/profile', async (c) => {
  const uid = c.get('uid');
  const { data: p } = await db().from('profiles').select('full_name,username,referral_code,created_at,kyc_status,bvn_last4,phone').eq('id', uid).single();
  const lv = await levelInfo(uid);
  return c.json({ name: p?.full_name ?? null, username: p?.username ?? null, email: (await userEmail(uid)) ?? null, kyc: p?.kyc_status, bvnLast4: p?.bvn_last4 ?? null,
    memberSince: p?.created_at, level: lv.current.level, levelName: lv.current.name, points: lv.points });
});

account.post('/username', async (c) => {
  const uid = c.get('uid'); const u = String(c.get('in')?.username ?? '').trim().toLowerCase();
  if (!usernameOk(u)) return c.json({ error: 'bad_username' }, 422);
  if (!(await allow(`uname:${uid}`, 3600, 5))) return c.json({ error: 'slow_down' }, 429);
  const { error } = await db().from('profiles').update({ username: u }).eq('id', uid);
  if (error) return c.json({ error: error.code === '23505' ? 'username_taken' : 'server_error' }, error.code === '23505' ? 409 : 500);
  return c.json({ username: u });
});

// Level, points and referral stats. Benefits table = what each level unlocks.
account.post('/rewards', async (c) => {
  const uid = c.get('uid'); const sb = db();
  const [lv, me, referred, rewards] = await Promise.all([
    levelInfo(uid),
    sb.from('profiles').select('referral_code').eq('id', uid).single(),
    sb.from('profiles').select('id', { count: 'exact', head: true }).eq('referred_by', uid),
    sb.from('referral_rewards').select('amount').eq('referrer_id', uid),
  ]);
  const code = me.data?.referral_code ?? '';
  return c.json({
    points: lv.points, volumeKobo: lv.volume, level: { level: lv.current.level, name: lv.current.name }, next: lv.next ? { level: lv.next.level, name: lv.next.name, toNext: lv.toNext } : null, progress: lv.progress,
    benefits: levels().map((l) => ({ level: l.level, name: l.name, minPoints: l.minPoints, withdrawDailyKobo: l.withdrawDailyKobo })),
    referral: { code, link: `${(process.env.APP_URL ?? '').replace(/\/$/, '')}/?ref=${code}`, referred: referred.count ?? 0, rewarded: rewards.data?.length ?? 0, earnedKobo: (rewards.data ?? []).reduce((n, r) => n + Number(r.amount), 0), program: referralProgram() },
  });
});

// Where you are signed in. The handle is a short prefix of the session hash: it can identify a session but never log in.
account.post('/sessions', async (c) => {
  const uid = c.get('uid'); const me = currentHash(c, 'user'); const now = Date.now();
  const { data } = await db().from('sessions').select('id_hash,created_at,last_seen_at,ip,ua,expires_at,idle_seconds').eq('user_id', uid).eq('kind', 'user').is('revoked_at', null).gt('expires_at', new Date().toISOString()).order('last_seen_at', { ascending: false }).limit(20);
  return c.json({ sessions: (data ?? []).filter((s) => new Date(s.last_seen_at).getTime() + s.idle_seconds * 1000 > now)
    .map((s) => ({ handle: s.id_hash.slice(0, 12), device: parseUa(s.ua), ip: maskIp(s.ip), lastSeen: s.last_seen_at, current: s.id_hash === me })) });
});
account.post('/sessions/revoke', async (c) => {
  const uid = c.get('uid'); const h = String(c.get('in')?.handle ?? '');
  if (!/^[0-9a-f]{12}$/.test(h)) return c.json({ error: 'bad_input' }, 400);
  const me = currentHash(c, 'user'); if (me && me.startsWith(h)) return c.json({ error: 'use_logout' }, 409);
  await db().from('sessions').update({ revoked_at: new Date().toISOString() }).eq('user_id', uid).eq('kind', 'user').like('id_hash', `${h}%`);
  return c.json({ ok: true });
});
account.post('/sessions/revoke-others', async (c) => { await revokeUserSessions(c.get('uid'), 'user', currentRaw(c, 'user')); return c.json({ ok: true }); });
