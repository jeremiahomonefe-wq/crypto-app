// Rotate the key that encrypts data at rest (and optionally the BVN hash key) after a suspected leak.
//   OLD_DATA_KEY=... NEW_DATA_KEY=... SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... npx tsx scripts/rotate-keys.ts --dry-run
//   (then without --dry-run, then deploy with DATA_KEY=<new>)
//   --rotate-hash  also recomputes bvn_hash under NEW_HASH_KEY and CLEARS every transaction PIN (PINs are keyed to HASH_KEY and cannot be migrated; users simply set a new PIN at next login)
import { createClient } from '@supabase/supabase-js';
import { bs, subtle, unb64, utf8 } from '../shared/webcrypto.js';
import { importDataKey, rotateValue, decryptWith } from '../server/rotate.js';

const dry = process.argv.includes('--dry-run'), rotateHash = process.argv.includes('--rotate-hash');
const need = (k: string) => { const v = process.env[k]; if (!v) throw new Error(`set ${k}`); return v; };
const oldKey = await importDataKey(need('OLD_DATA_KEY')), newKey = await importDataKey(need('NEW_DATA_KEY'));
if (need('OLD_DATA_KEY') === need('NEW_DATA_KEY')) throw new Error('new key must differ from the old key');
const hk = rotateHash ? await subtle.importKey('raw', bs(unb64(need('NEW_HASH_KEY'))), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']) : null;
const hmacHex = async (v: string) => [...new Uint8Array(await subtle.sign('HMAC', hk!, bs(utf8(v))))].map((b) => b.toString(16).padStart(2, '0')).join('');
const sb = createClient(need('SUPABASE_URL'), need('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });

let changed = 0, skipped = 0;
for (let from = 0; ; from += 500) {
  const { data: rows, error } = await sb.from('profiles').select('id,bvn_cipher,kyc_data_cipher').not('bvn_cipher', 'is', null).order('id').range(from, from + 499);
  if (error) throw new Error(error.message);
  if (!rows?.length) break;
  for (const r of rows) {
    const patch: Record<string, string> = {};
    const b = await rotateValue(oldKey, newKey, r.bvn_cipher, 'bvn'); if (b.changed) patch.bvn_cipher = b.value;
    if (r.kyc_data_cipher) { const k = await rotateValue(oldKey, newKey, r.kyc_data_cipher, 'kyc'); if (k.changed) patch.kyc_data_cipher = k.value; }
    if (hk) patch.bvn_hash = await hmacHex(`bvn|${await decryptWith(newKey, patch.bvn_cipher ?? r.bvn_cipher, 'bvn')}`);
    if (Object.keys(patch).length === 0) { skipped++; continue; }
    if (!dry) { const { error: e } = await sb.from('profiles').update(patch).eq('id', r.id); if (e) throw new Error(`update ${r.id}: ${e.message}`); }
    changed++;
  }
}
const { data: admins } = await sb.from('admin_users').select('user_id,totp_secret_cipher');
for (const a of admins ?? []) { const t = await rotateValue(oldKey, newKey, a.totp_secret_cipher, 'totp'); if (t.changed) { changed++; if (!dry) await sb.from('admin_users').update({ totp_secret_cipher: t.value }).eq('user_id', a.user_id); } }
if (hk && !dry) await sb.from('user_security').update({ pin_hash: null, pin_attempts: 0, pin_locked_until: null }).not('pin_hash', 'is', null);
console.log(`${dry ? 'DRY RUN: would change' : 'changed'} ${changed} value(s), skipped ${skipped} already on the new key.${hk ? (dry ? ' PINs would be cleared.' : ' PINs cleared.') : ''}`);
console.log(`Next: set DATA_KEY to the new key${hk ? ' and HASH_KEY to the new hash key' : ''} in Vercel, redeploy, then destroy the old key(s).`);
