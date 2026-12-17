import { Hono } from 'hono';
import { db } from '../db.js';
import { requireAuth } from '../auth.js';
import { unsealField, type AppEnv } from '../session.js';
import { encryptAtRest, decryptAtRest, hmacHex } from '../atrest.js';
import { selfieBvn } from '../providers/dojah.js';
import { provisionAnchor } from '../provision.js';
import { parseAddress, ngPhone, toIsoDate, toGender } from '../validate.js';
import { validateSelfieJpeg } from '../security.js';
import { userEmail } from '../supa-auth.js';
import { notifyUser } from '../notify.js';

export const kyc = new Hono<AppEnv>();
kyc.use('*', requireAuth);

const MAX_FAILS = 3;
const MIN_CONF = Number(process.env.DOJAH_MIN_CONFIDENCE ?? 90);

// Returns only what the screen needs: no BVN, no provider ids.
kyc.post('/status', async (c) => {
  const uid = c.get('uid');
  const { data: p } = await db().from('profiles').select('kyc_status,bvn_last4,full_name').eq('id', uid).single();
  const { data: va } = await db().from('virtual_accounts')
    .select('account_number,bank_name').eq('user_id', uid).maybeSingle();
  return c.json({
    status: p?.kyc_status ?? 'none',
    name: p?.full_name ?? null,
    bvnLast4: p?.bvn_last4 ?? null,
    virtualAccount: va ? { accountNumber: va.account_number, bankName: va.bank_name } : null,
  });
});

// Input: { bvn: Sealed("bvn"), selfie: Sealed("selfie"), address: {line1, city, state, postalCode} }
kyc.post('/verify', async (c) => {
  const uid = c.get('uid');
  const input = c.get('in');
  let bvn: string, selfie: string;
  try {
    bvn = await unsealField(input.bvn, 'bvn');
    selfie = (await unsealField(input.selfie, 'selfie')).replace(/^data:image\/\w+;base64,/, '');
  } catch { return c.json({ error: 'bad_input' }, 400); }
  if (!/^\d{11}$/.test(bvn) || !validateSelfieJpeg(selfie).ok) {
    return c.json({ error: 'bad_input' }, 400);
  }

  const address = input.address ? parseAddress(input.address) : undefined;
  if (input.address && !address) return c.json({ error: 'bad_address' }, 400);

  const sb = db();
  const { data: p } = await sb.from('profiles').select('kyc_status,kyc_locked_until').eq('id', uid).single();
  if (p?.kyc_status === 'verified') return c.json({ error: 'already_verified' }, 409);
  if (p?.kyc_locked_until && new Date(p.kyc_locked_until) > new Date()) {
    return c.json({ error: 'locked', until: p.kyc_locked_until }, 429);
  }

  const bvnHash = await hmacHex(`bvn|${bvn}`);
  const { data: dup } = await sb.from('profiles').select('id').eq('bvn_hash', bvnHash).neq('id', uid).maybeSingle();
  if (dup) return c.json({ error: 'verification_failed' }, 422);   // generic: don't reveal BVN is registered

  const r = await selfieBvn(bvn, selfie);
  if (!r.ok) return c.json({ error: 'provider_unavailable' }, 502);   // not the user's fault: no strike

  if (!r.match || r.confidence < MIN_CONF) {
    const { data } = await sb.rpc('register_kyc_failure', { p_uid: uid, p_max: MAX_FAILS, p_lock_minutes: 60 });
    return c.json({ error: 'verification_failed', locked: !!data?.[0]?.locked_until }, 422);
  }

  const i = r.identity;
  const { error } = await sb.from('profiles').update({
    kyc_status: 'verified',
    kyc_confidence: r.confidence,
    kyc_verified_at: new Date().toISOString(),
    kyc_attempts: 0,
    full_name: [i.firstName, i.lastName].filter(Boolean).join(' '),
    phone: i.phone || null,
    bvn_cipher: await encryptAtRest(bvn, 'bvn'),
    bvn_hash: bvnHash,
    bvn_last4: bvn.slice(-4),
    kyc_data_cipher: await encryptAtRest(JSON.stringify({ ...i, dob: toIsoDate(i.dob), gender: toGender(i.gender), address }), 'kyc'),
  }).eq('id', uid);
  if (error) return c.json({ error: error.code === '23505' ? 'verification_failed' : 'server_error' }, 422);

  await notifyUser(uid, 'security', { event: 'kyc_verified' });
  // Verification is committed first; a provider outage must not make the user re-do the selfie.
  const provisioned = await provisionAnchor(uid, await userEmail(uid)).then(() => true, () => false);
  return c.json({ status: 'verified', provisioned });
});

// Retry endpoint for users whose Anchor provisioning failed after verification.
kyc.post('/provision', async (c) => {
  // An address can be added here when verification was saved without one.
  const input = c.get('in');
  if (input?.address || input?.phone) {
    const address = input.address ? parseAddress(input.address) : undefined;
    const phone = input.phone ? ngPhone(input.phone) : undefined;
    if (input.phone && !phone) return c.json({ provisioned: false, reason: 'phone_required' }, 400);
    if (input.address && !address) return c.json({ provisioned: false, reason: 'bad_address' }, 400);
    const { data: p } = await db().from('profiles').select('kyc_status,kyc_data_cipher').eq('id', c.get('uid')).single();
    if (p?.kyc_status !== 'verified' || !p.kyc_data_cipher) return c.json({ provisioned: false, reason: 'not_verified' }, 409);
    const kd = JSON.parse(await decryptAtRest(p.kyc_data_cipher, 'kyc'));
    const { error } = await db().from('profiles').update({ kyc_data_cipher: await encryptAtRest(JSON.stringify({ ...kd, ...(address && { address }), ...(phone && { phone }) }), 'kyc') }).eq('id', c.get('uid'));
    if (error) return c.json({ provisioned: false, reason: 'store_failed' }, 500);
  }
  try { await provisionAnchor(c.get('uid'), await userEmail(c.get('uid'))); return c.json({ provisioned: true }); }
  catch (e) {
    const err = e as Error & { status?: number };
    console.error('provision failed', err.message, err.status ?? '', process.env.ANCHOR_API_KEY ? 'key set' : 'ANCHOR_API_KEY missing');
    // A short code only: our own error names and Anchor's HTTP status, never customer data.
    const reason = !process.env.ANCHOR_API_KEY ? 'ANCHOR_API_KEY missing' : /^[a-z_]+$/.test(err.message) ? `${err.message} ${err.status ?? ''}`.trim() : err.message.startsWith('Missing env ') ? err.message : 'internal';
    // Anchor's own explanation (numbers and emails already masked) is shown in sandbox only.
    const sandbox = (process.env.ANCHOR_BASE_URL ?? 'sandbox').includes('sandbox');
    const detail = (e as { detail?: string }).detail;
    return c.json({ provisioned: false, reason: sandbox && detail ? `${reason} ${detail}` : reason }, 502);
  }
});
