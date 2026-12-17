// Each verified user gets their own Anchor deposit account. Every step is saved, so "Check again" resumes where it stopped.
import { db } from './db.js';
import { decryptAtRest } from './atrest.js';
import { ngPhone } from './validate.js';
import * as anchor from './providers/anchor.js';

export async function provisionAnchor(uid: string, email?: string) {
  const sb = db();
  const { data: p } = await sb.from('profiles').select('kyc_status,bvn_cipher,kyc_data_cipher,anchor_customer_id,anchor_deposit_account_id').eq('id', uid).single();
  if (!p || p.kyc_status !== 'verified' || !p.bvn_cipher || !p.kyc_data_cipher) throw new Error('not_verified');
  if (!email) throw new Error('email_required');
  const { data: have } = await sb.from('virtual_accounts').select('id').eq('user_id', uid).maybeSingle();
  if (have) return;

  const save = async (patch: Record<string, string>) => {
    const { error } = await sb.from('profiles').update(patch).eq('id', uid);
    if (error) throw new Error('store_failed');
  };
  let accountId: string | null = p.anchor_deposit_account_id;
  if (!accountId) {
    const kd = JSON.parse(await decryptAtRest(p.kyc_data_cipher, 'kyc'));
    const bvn = await decryptAtRest(p.bvn_cipher, 'bvn');
    if (!kd.address) throw new Error('address_required');
    const phone = ngPhone(kd.phone);
    if (!phone) throw new Error('phone_required');
    if (!kd.dob || !kd.gender) throw new Error('bvn_details_incomplete');
    let customerId: string | null = p.anchor_customer_id;
    if (!customerId) {
      customerId = await anchor.createCustomer({ firstName: kd.firstName, lastName: kd.lastName, middleName: kd.middleName || undefined,
        email, phone, dob: kd.dob, gender: kd.gender, bvn, address: kd.address });
      await save({ anchor_customer_id: customerId });
    }
    // Refused if already verified or still in progress; creating the account below is the real test.
    let refused = '';
    await anchor.verifyCustomer(customerId, { bvn, dob: kd.dob, gender: kd.gender }).catch((e: anchor.AnchorError) => { refused = e.detail ?? ''; });
    accountId = await anchor.createDepositAccount(customerId).catch((e: anchor.AnchorError) => {
      if (refused) e.detail = `${e.detail ?? ''} | identity check: ${refused}`;
      throw e;
    });
    await save({ anchor_deposit_account_id: accountId });
  }
  const n = await anchor.getAccountNumber(accountId);
  if (!n) throw new Error('account_number_pending');
  const { error } = await sb.from('virtual_accounts').insert({
    user_id: uid, anchor_ref: accountId, account_number: n.accountNumber, bank_name: n.bankName,   // anchor_ref = deposit account id
  });
  if (error && error.code !== '23505') throw new Error('store_failed');
}
