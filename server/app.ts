import { deposit } from './routes/deposit.js';
import { Hono } from 'hono';
import { handshake, envelope, type AppEnv } from './session.js';
import { requireAuth } from './auth.js';
import { kyc } from './routes/kyc.js';
import { pin } from './routes/pin.js';
import { wallet } from './routes/wallet.js';
import { withdraw } from './routes/withdraw.js';
import { buy } from './routes/buy.js';
import { auth } from './routes/auth.js';
import { account } from './routes/account.js';
import { notify } from './routes/notify.js';
import { support } from './routes/support.js';
import { tools } from './routes/tools.js';
import { httpsOnly, csrf } from './security.js';
import { allow, ipKey } from './ratelimit.js';

const app = new Hono<AppEnv>().basePath('/api');
app.use('*', httpsOnly);
app.use('*', csrf);

// Only unauthenticated, unencrypted route: the key exchange itself.
app.post('/handshake', async (c) => {
  if (!(await allow(ipKey(c, 'hs'), 60, 120))) return c.json({ error: 'slow_down' }, 429);
  const body = await c.req.json().catch(() => null);
  if (!body || typeof body.cp !== 'string') return c.json({ error: 'bad_request' }, 400);
  try { return c.json(await handshake(body.cp), 200, { 'cache-control': 'no-store' }); }
  catch { return c.json({ error: 'bad_request' }, 400); }
});

// Everything below is wrapped in the encrypted envelope.
const secure = new Hono<AppEnv>();
secure.use('*', envelope);
secure.post('/session/ping', requireAuth, (c) => c.json({ ok: true, uid: c.get('uid') }));
secure.route('/auth', auth);
secure.route('/kyc', kyc);
secure.route('/pin', pin);
secure.route('/wallet', wallet);
secure.route('/deposit', deposit);
secure.route('/withdraw', withdraw);
secure.route('/buy', buy);
secure.route('/account', account);
secure.route('/notify', notify);
secure.route('/support', support);
secure.route('/tools', tools);
app.route('/', secure);

app.onError((err, c) => {
  console.error('unhandled', c.req.path, err.name, err.message.startsWith('Missing env ') || err.message === 'session_create_failed' ? err.message : '');   // name only: messages can carry provider/PII fragments
  return c.json({ error: 'server_error' }, 500);
});

export default app;
