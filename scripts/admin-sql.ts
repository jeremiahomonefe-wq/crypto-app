// Makes an EXISTING account an admin without any network access: prints SQL to paste into the Supabase SQL editor.
//   npx tsx --env-file=.env.admin scripts/admin-sql.ts you@company.com
import { encryptAtRest } from '../server/atrest.js';
import { newSecret } from '../server/totp.js';

const email = (process.argv[2] ?? '').trim().toLowerCase();
if (!/^[a-z0-9._+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(email)) throw new Error('usage: admin-sql.ts <email>');
const secret = newSecret();
const cipher = await encryptAtRest(secret, 'totp');
console.log(`
--- 1. Paste into Supabase SQL Editor and Run. It must return one row. ---
insert into public.admin_users (user_id, role, totp_secret_cipher, totp_last_step)
select id, 'admin', '${cipher}', 0 from auth.users where lower(email) = '${email}'
on conflict (user_id) do update set (role, totp_secret_cipher, totp_last_step) = row(excluded.role, excluded.totp_secret_cipher, excluded.totp_last_step)
returning user_id, role;

--- 2. Add this setup key to your authenticator app (time-based). Keep it private. ---
${secret}
`);
