import { createMiddleware } from 'hono/factory';
import { loadSession } from './sessions.js';
import type { AppEnv } from './session.js';

// Identity comes ONLY from the HttpOnly session cookie, looked up server-side. Nothing in the request
// body can claim to be a user.
export const requireAuth = createMiddleware<AppEnv>(async (c, next) => {
  const s = await loadSession(c, 'user');
  if (!s) return c.json({ error: 'unauthorized' }, 401);
  c.set('uid', s.userId);
  await next();
});
