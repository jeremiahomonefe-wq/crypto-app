import { createMiddleware } from 'hono/factory';
import type { Context } from 'hono';
import { db } from '../db.js';
import { loadSession } from '../sessions.js';
import { clientIp } from '../security.js';
import type { AppEnv } from '../session.js';

// Every admin route: valid ADMIN session + MFA flag + still listed in admin_users (removing an admin cuts
// access on the very next request). 'admin' role can change things; 'viewer' is read-only.
export const adminGuard = (role: 'admin' | 'viewer' = 'viewer') => createMiddleware<AppEnv>(async (c, next) => {
  const s = await loadSession(c, 'admin');
  if (!s || !s.mfa) return c.json({ error: 'unauthorized' }, 401);
  const { data } = await db().from('admin_users').select('role').eq('user_id', s.userId).maybeSingle();
  if (!data) return c.json({ error: 'unauthorized' }, 401);
  if (role === 'admin' && data.role !== 'admin') return c.json({ error: 'read_only' }, 403);
  c.set('uid', s.userId);
  c.set('adminRole', data.role);
  await next();
});

// Written BEFORE the action; if the audit row cannot be saved, the action does not happen.
export async function audit(c: Context<AppEnv>, action: string, target: string | null, detail: Record<string, unknown> = {}) {
  const { error } = await db().from('admin_audit').insert({ admin_id: c.get('uid'), action, target, detail, ip: clientIp(c) });
  if (error) throw new Error('audit_failed');
}
