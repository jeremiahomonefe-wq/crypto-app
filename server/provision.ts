// Idempotent. Option A: each verified user gets a permanent Anchor Reserved Account number.
// Payments to it settle into the shared payout/settlement account set on your Anchor dashboard.
import { db } from './db.js';
import { decryptAtRest } from './atrest.js';
import * as anchor from './providers/anchor.js';

export async function provisionAnchor(uid: string, email?: string) {
  const sb = db();
  const { data: p } = await sb.from('profiles').select('kyc_status,bvn_cipher,kyc_data_cipher').eq('id', uid).single();
  if (!p || p.kyc_status !== 'verified' || !p.bvn_cipher || !p.kyc_data_cipher) throw new Error('not_verified');
  if (!email) throw new Error('email_required');

  const { data: have } = await sb.from('virtual_accounts').select('id').eq('user_id', uid).maybeSingle();
  if (have) return;

  const kd = JSON.parse(await decryptAtRest(p.kyc_data_cipher, 'kyc'));
  const v = await anchor.createReservedAccount({
    provider: process.env.ANCHOR_RESERVED_PROVIDER ?? 'ninepsb',
    firstName: kd.firstName, lastName: kd.lastName, email,
    bvn: await decryptAtRest(p.bvn_cipher, 'bvn'),
  });
  const { error } = await sb.from('virtual_accounts').insert({
    user_id: uid, anchor_ref: v.id, account_number: v.accountNumber, bank_name: v.bankName,   // anchor_ref = reserved account id
  });
  if (error && error.code !== '23505') throw new Error('store_failed');
}
