import { Hono } from 'hono';
import { envelope, type AppEnv } from './session.js';
import { httpsOnly, csrf, adminIpAllow } from './security.js';
import { adminAuth } from './admin/auth.js';
import { admin } from './admin/routes.js';

// A separate function from the customer API: its own IP allowlist, its own cookie, its own session kind.
const app = new Hono<AppEnv>().basePath('/api/admin');
app.use('*', httpsOnly);
app.use('*', csrf);
app.use('*', adminIpAllow);
const secure = new Hono<AppEnv>();
secure.use('*', envelope);
secure.route('/auth', adminAuth);
secure.route('/', admin);
app.route('/', secure);
app.onError((err, c) => { console.error('admin-unhandled', err.name); return c.json({ error: 'server_error' }, 500); });
export default app;
