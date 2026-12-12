// Creates (or resets the authenticator of) an admin. Run from a trusted machine with production env vars:
//   npx tsx scripts/create-admin.ts you@company.com [admin|viewer] [--reset-totp]
// No web enrolment exists, so there is nothing for an attacker to enrol themselves through.
import { createClient } from '@supabase/supabase-js';
import { randomBytes } from 'node:crypto';
import { encryptAtRest } from '../server/atrest.js';
import { newSecret, otpauthUri } from '../server/totp.js';

const [email, role = 'admin', flag] = process.argv.slice(2);
if (!email || !['admin', 'viewer'].includes(role)) throw new Error('usage: create-admin.ts <email> [admin|viewer] [--reset-totp]');
const sb = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
const anon = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_ANON_KEY!, { auth: { persistSession: false } });

let uid: string | undefined;
const created = await sb.auth.admin.createUser({ email, email_confirm: true, password: randomBytes(24).toString('base64url') });   // random: nobody knows it
if (created.data.user) uid = created.data.user.id;
else {
  for (let page = 1; !uid && page < 20; page++) {
    const { data } = await sb.auth.admin.listUsers({ page, perPage: 200 });
    uid = data.users.find((u) => u.email?.toLowerCase() === email.toLowerCase())?.id;
    if (!data.users.length) break;
  }
  if (!uid) throw new Error('could not create or find that user');
  const { data: existing } = await sb.from('admin_users').select('user_id').eq('user_id', uid).maybeSingle();
  if (existing && flag !== '--reset-totp') throw new Error('already an admin; pass --reset-totp to issue a new authenticator');
}
const secret = newSecret();
const { error } = await sb.from('admin_users').upsert({ user_id: uid, role, totp_secret_cipher: await encryptAtRest(secret, 'totp'), totp_last_step: 0 });
if (error) throw new Error(error.message);
await sb.from('sessions').update({ revoked_at: new Date().toISOString() }).eq('user_id', uid).is('revoked_at', null);
await anon.auth.resetPasswordForEmail(email, { redirectTo: `${(process.env.APP_URL ?? '').replace(/\/$/, '')}/auth/reset` });

console.log(`\nAdmin ready: ${email} (${role})`);
console.log('1. They set their password from the reset email just sent (the link expires; the initial password is random and unknown).');
console.log('2. Add this to an authenticator app (shown ONCE, never stored in plain text):\n');
console.log(otpauthUri(email, secret), '\n\nSecret:', secret, '\n');
