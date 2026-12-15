// Supabase Auth is used ONLY as a password vault + email sender, and only from the server.
// Passwords are hashed by Supabase Auth (bcrypt); this app never stores or logs one.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { createHash } from 'node:crypto';
import { env } from './config.js';
import { db } from './db.js';

// Fresh, stateless client per call: no session is ever shared between requests.
export const authClient = (): SupabaseClient =>
  createClient(env('SUPABASE_URL'), env('SUPABASE_ANON_KEY'), { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });

const cache = new Map<string, { email: string; at: number }>();
export async function userEmail(uid: string): Promise<string | undefined> {
  const hit = cache.get(uid);
  if (hit && Date.now() - hit.at < 300_000) return hit.email;
  const { data } = await db().auth.admin.getUserById(uid);
  const email = data.user?.email;
  if (email) cache.set(uid, { email, at: Date.now() });
  return email;
}
// Supabase rejects very short and very long passwords, so it is given a fixed-length SHA-256 of what was typed.
export const vaultPassword = (password: string) => createHash('sha256').update(password).digest('base64url');

// Check a password without creating any lasting provider session.
export async function checkPassword(email: string, password: string): Promise<string | null> {
  const { data, error } = await authClient().auth.signInWithPassword({ email, password: vaultPassword(password) });
  if (error || !data.session || !data.user) return null;
  await db().auth.admin.signOut(data.session.access_token, 'local').catch(() => undefined);   // tokens are discarded, never given to the browser
  return data.user.id;
}
