import { Hono } from 'hono';
import { db } from '../db.js';
import { requireAuth } from '../auth.js';
import type { AppEnv } from '../session.js';
import { authClient, checkPassword, userEmail, vaultPassword } from '../supa-auth.js';
import { startSession, endSession, revokeUserSessions, currentRaw } from '../sessions.js';
import { allow, emailKey, ipKey, reset } from '../ratelimit.js';
import { clientIp, normEmail, passwordProblem } from '../security.js';
import { notifyUser } from '../notify.js';
import { mailOn, sendMail } from '../mail.js';
import { maskIp, parseUa } from '../device.js';

export const auth = new Hono<AppEnv>();
const APP = () => (process.env.APP_URL ?? '').replace(/\/$/, '');
const GENERIC = { error: 'invalid_credentials' };

// Passwords arrive inside the encrypted envelope, are checked by Supabase Auth (bcrypt) and never stored here.
auth.post('/signup', async (c) => {
  const { email: raw, password, ref } = c.get('in') ?? {};
  const email = normEmail(raw);
  if (!email) return c.json({ error: 'bad_input' }, 400);
  const refCode = typeof ref === 'string' && /^[A-Za-z0-9]{6,10}$/.test(ref) ? ref.toUpperCase() : undefined;   // a referral code, validated; the database links it
  if (!(await allow(ipKey(c, 'signup'), 3600, 30)) || !(await allow(await emailKey('signup', email), 3600, 10))) return c.json({ error: 'slow_down' }, 429);
  const bad = passwordProblem(password);
  if (bad) return c.json({ error: bad }, 422);
  const meta = refCode ? { ref: refCode } : undefined;
  if (mailOn()) {
    const { data, error } = await db().auth.admin.generateLink({ type: 'signup', email, password: vaultPassword(password as string), options: { data: meta } });
    if (error) console.error('signup link failed', error.status);
    else await sendMail(email, 'Confirm your email', 'Tap the button to finish creating your account.', { label: 'Confirm email', url: `${APP()}/auth/confirm?token_hash=${data.properties.hashed_token}` });
  } else await authClient().auth.signUp({ email, password: vaultPassword(password as string), options: { emailRedirectTo: `${APP()}/auth/confirm`, data: meta } });
  return c.json({ ok: true });                                  // identical whether or not the email already exists
});

auth.post('/login', async (c) => {
  const { email: raw, password } = c.get('in') ?? {};
  const email = normEmail(raw);
  if (!email || typeof password !== 'string' || password.length > 4096) return c.json(GENERIC, 401);
  const ek = await emailKey('login', email);
  if (!(await allow(ipKey(c, 'login'), 600, 30)) || !(await allow(ek, 900, 5))) return c.json({ error: 'slow_down' }, 429);

  const uid = await checkPassword(email, password);
  if (!uid) return c.json(GENERIC, 401);                        // same answer for "no such user" and "wrong password"
  const { data: isAdmin } = await db().from('admin_users').select('user_id').eq('user_id', uid).maybeSingle();
  if (isAdmin) return c.json(GENERIC, 401);                     // admin accounts cannot use the customer app
  await reset(ek);
  await startSession(c, 'user', uid);
  await notifyUser(uid, 'security', { event: 'login', device: parseUa(c.req.header('user-agent')), ip: maskIp(clientIp(c)) });
  return c.json({ ok: true });
});

auth.post('/logout', async (c) => { await endSession(c, 'user'); return c.json({ ok: true }); });
auth.post('/me', requireAuth, (c) => c.json({ userId: c.get('uid') }));

// Always 200 (no account enumeration). Link expiry is enforced by Supabase: set "Email OTP expiration" to 900s.
auth.post('/reset/request', async (c) => {
  const email = normEmail(c.get('in')?.email);
  if (email && (await allow(ipKey(c, 'reset'), 3600, 5)) && (await allow(await emailKey('reset', email), 3600, 3))) {
    if (mailOn()) {
      const { data, error } = await db().auth.admin.generateLink({ type: 'recovery', email });
      if (!error) await sendMail(email, 'Reset your password', 'Tap the button to choose a new password. The link works once.', { label: 'Reset password', url: `${APP()}/auth/reset?token_hash=${data.properties.hashed_token}` });
    } else await authClient().auth.resetPasswordForEmail(email, { redirectTo: `${APP()}/auth/reset` });
  }
  return c.json({ ok: true });
});

// Input: { tokenHash, password }. The emailed link is single-use and expires; a success kills every session.
auth.post('/reset/confirm', async (c) => {
  const { tokenHash, password } = c.get('in') ?? {};
  if (typeof tokenHash !== 'string' || tokenHash.length < 10 || tokenHash.length > 200) return c.json({ error: 'bad_input' }, 400);
  if (!(await allow(ipKey(c, 'resetc'), 3600, 10))) return c.json({ error: 'slow_down' }, 429);
  const sb = authClient();
  const { data, error } = await sb.auth.verifyOtp({ token_hash: tokenHash, type: 'recovery' });
  if (error || !data.user || !data.session) return c.json({ error: 'link_expired' }, 410);
  const bad = passwordProblem(password);
  if (bad) return c.json({ error: bad }, 422);
  const { error: upErr } = await sb.auth.updateUser({ password: vaultPassword(password as string) });
  await db().auth.admin.signOut(data.session.access_token, 'global').catch(() => undefined);
  if (upErr) return c.json({ error: 'server_error' }, 500);
  await revokeUserSessions(data.user.id);
  await notifyUser(data.user.id, 'security', { event: 'password_changed' });
  return c.json({ ok: true });
});

// Input: { tokenHash } from the signup confirmation email.
auth.post('/confirm', async (c) => {
  const { tokenHash } = c.get('in') ?? {};
  if (typeof tokenHash !== 'string' || tokenHash.length < 10 || tokenHash.length > 200) return c.json({ error: 'bad_input' }, 400);
  if (!(await allow(ipKey(c, 'confirm'), 3600, 20))) return c.json({ error: 'slow_down' }, 429);
  const { data, error } = await authClient().auth.verifyOtp({ token_hash: tokenHash, type: 'email' });
  if (data.session) await db().auth.admin.signOut(data.session.access_token, 'global').catch(() => undefined);
  return error ? c.json({ error: 'link_expired' }, 410) : c.json({ ok: true });
});

// Input: { current, next }. Other devices are signed out.
auth.post('/password/change', requireAuth, async (c) => {
  const uid = c.get('uid');
  const { current, next } = c.get('in') ?? {};
  if (typeof current !== 'string' || typeof next !== 'string') return c.json({ error: 'bad_input' }, 400);
  if (!(await allow(`pwchg:${uid}`, 900, 5))) return c.json({ error: 'slow_down' }, 429);
  const email = await userEmail(uid);
  if (!email || (await checkPassword(email, current)) !== uid) return c.json({ error: 'wrong_password' }, 403);
  const bad = passwordProblem(next);
  if (bad) return c.json({ error: bad }, 422);
  const { error } = await db().auth.admin.updateUserById(uid, { password: vaultPassword(next) });
  if (error) return c.json({ error: 'server_error' }, 500);
  await revokeUserSessions(uid, 'user', currentRaw(c, 'user'));
  await notifyUser(uid, 'security', { event: 'password_changed' });
  return c.json({ ok: true });
});
