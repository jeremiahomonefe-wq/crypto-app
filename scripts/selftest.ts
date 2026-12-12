import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import { Hono } from 'hono';
import { generateKeys } from './gen-keys.js';

const keys = await generateKeys();
Object.assign(process.env, { ...keys, SUPABASE_URL: 'http://localhost', SUPABASE_SERVICE_ROLE_KEY: 'x', BREET_WEBHOOK_SECRET: 'whsec_test', PWNED_CHECK: 'off' });
const { default: app } = await import('../server/app.js');
const { createSecureClient } = await import('../client/secure-client.js');
const { unsealField } = await import('../server/session.js');
const { encryptAtRest, decryptAtRest } = await import('../server/atrest.js');
const { pinIsAcceptable } = await import('../server/pin.js');
const { sellEntries, verifyBreetRequest } = await import('../server/breet-sell.js');
const { namesMatch, transferReference } = await import('../server/withdraw.js');
const { mapTransferStatus, parsePayin } = await import('../server/providers/anchor.js');
const v = await import('../server/validate.js');
const { quoteKobo, withSpread } = await import('../server/buy.js');
const { rateSane, planConversion } = await import('../server/float.js');
const bp = await import('../server/providers/breet.js');
const collections = await import('../server/collections.js');
const { payinIdFromEvent, creditEntries } = collections;
const checkPayin: (p: unknown) => void = collections.checkPayin as (p: unknown) => void;
const { anchorSignatureOk } = await import('../server/webhooks/anchor.js');
const secu = await import('../server/security.js');
const { b32encode, verifyTotp, hotp, b32decode } = await import('../server/totp.js');
const { cookieOptions, cookieName } = await import('../server/sessions.js');
const rl = await import('../server/ratelimit.js');
const rot = await import('../server/rotate.js');
const { buildTxDetail } = await import('../server/txdetail.js');
const fmt = await import('../server/fmt.js');
const { formatNotification } = await import('../server/notify.js');
const lv = await import('../server/levels.js');
const devc = await import('../server/device.js');
const stm = await import('../server/statement.js');
const px = await import('../server/prices.js');
const { referralProgram } = await import('../server/routes/account.js');
const { readFileSync, readdirSync, statSync } = await import('node:fs');
const { join } = await import('node:path');
rl.__setLimiterBackend(async () => true);                       // no database in unit tests (SQL tests cover the real limiter)

// Route client fetches straight into the Hono app, and record raw traffic for replay / header tests.
const BASE = 'https://app.test';
const wire: { url: string; init: RequestInit }[] = []; let lastRes: Response | undefined;
globalThis.fetch = (async (url: string, init: RequestInit) => { wire.push({ url, init }); lastRes = await app.request(url, init); return lastRes; }) as typeof fetch;
const mk = (signPub = JSON.parse(keys.VITE_SIGN_PUB_JWK)) => createSecureClient({ apiBase: BASE, signPub, sealPub: keys.VITE_SEAL_PUB });

// 1. Full encrypted round trip; the session cookie survives the envelope and is HttpOnly + Secure + SameSite=Strict
const cl = mk();
const r1 = await cl.call('/api/auth/logout');
assert.equal(r1.status, 200); assert.deepEqual(r1.data, { ok: true });
const sc = lastRes!.headers.get('set-cookie') ?? '';
assert.match(sc, /^__Host-sid=;/); assert.match(sc, /Secure/); assert.match(sc, /Path=\//); assert.ok(!/Domain=/i.test(sc), '__Host- cookies must not set Domain');
assert.ok(!String(wire.at(-1)!.init.body).includes('logout'), 'request body is ciphertext');
console.log('ok  encrypted round trip; cookie headers survive the envelope');
const last = wire.at(-1)!;

// 2. Replay of a captured request is rejected
assert.equal((await app.request(last.url, last.init)).status, 409);
console.log('ok  replay rejected');

// 3. Request bound to its path (AAD): same ciphertext sent to another path fails
const other = await app.request(`${BASE}/api/pin/status`, { ...last.init });
assert.ok([400, 409].includes(other.status));
console.log('ok  path-binding enforced');

// 4. No session cookie -> 401 on every authenticated route
assert.equal((await cl.call('/api/auth/me')).status, 401); assert.equal((await cl.call('/api/wallet/overview')).status, 401);
console.log('ok  unauthenticated rejected');

// 5. Handshake from an impostor (wrong pinned signing key) is refused by the client
const evil = await generateKeys();
await assert.rejects(mk(JSON.parse(evil.VITE_SIGN_PUB_JWK)).call('/api/auth/me'), /signature_invalid/);
console.log('ok  handshake MITM detected');

// 6. Sealed fields: open with right context, fail with wrong one
const sealed = await cl.sealField('12345678901', 'bvn');
assert.equal(await unsealField(sealed, 'bvn'), '12345678901');
await assert.rejects(unsealField(sealed, 'pin'));
console.log('ok  sealed field context-bound');

// 7. At-rest encryption and PIN rules
const enc = await encryptAtRest('12345678901', 'bvn');
assert.equal(await decryptAtRest(enc, 'bvn'), '12345678901');
await assert.rejects(decryptAtRest(enc, 'kyc'));
assert.ok(!pinIsAcceptable('111111') && !pinIsAcceptable('123456') && !pinIsAcceptable('654321') && pinIsAcceptable('483920'));
console.log('ok  at-rest encryption + PIN rules');

// 8. Sell ledger entries: zero-sum, fee math in kobo, contra account moves by the gross
const e0 = sellEntries({ amountNgn: 20310.45645, feeBps: 100, userAcc: 'u', breetAcc: 'b', feeAcc: 'f' });
assert.equal(e0.entries.reduce((n, x) => n + x.amount, 0), 0);
assert.equal(e0.gross, 2031046); assert.equal(e0.fee, 20310);
assert.equal(e0.entries.find((x) => x.account_id === 'u')!.amount, 2031046 - 20310);
assert.equal(e0.entries.find((x) => x.account_id === 'b')!.amount, -2031046);
const e1 = sellEntries({ amountNgn: 1000, feeBps: 0, userAcc: 'u', breetAcc: 'b', feeAcc: 'f' });
assert.equal(e1.entries.length, 2); assert.equal(e1.entries.reduce((n, x) => n + x.amount, 0), 0);
console.log('ok  sell entries zero-sum with fee math');

// 9. Breet webhook authentication: allowlisted IP AND exact secret required
const H = (o: Record<string, string>) => ({ get: (n: string) => o[n.toLowerCase()] ?? null });
assert.ok(verifyBreetRequest(H({ 'x-real-ip': '46.101.201.155', 'x-webhook-secret': 'whsec_test' })));
assert.ok(!verifyBreetRequest(H({ 'x-real-ip': '46.101.201.155', 'x-webhook-secret': 'wrong' })));
assert.ok(!verifyBreetRequest(H({ 'x-real-ip': '1.2.3.4', 'x-webhook-secret': 'whsec_test' })));
assert.ok(!verifyBreetRequest(H({ 'x-webhook-secret': 'whsec_test' })));
assert.ok(verifyBreetRequest(H({ 'x-forwarded-for': '159.89.20.62, 10.0.0.1', 'x-webhook-secret': 'whsec_test' })));
console.log('ok  webhook IP + secret verification');

// 10. Payout controls: own-account name matching, input validation, provider status mapping
assert.ok(namesMatch('JOHN CHUKWU DOE', 'DOE JOHN CHUKWU'));
assert.ok(namesMatch('JOHN DOE', 'DOE JOHN EMEKA'));
assert.ok(!namesMatch('JOHN DOE', 'MARY SMITH'));
assert.ok(!namesMatch('JOHN DOE', 'JOHN SMITH'), 'one shared name is not enough');
assert.ok(!namesMatch('', 'JOHN DOE'));
assert.ok(v.isKobo(50000) && !v.isKobo(0) && !v.isKobo(-5) && !v.isKobo(10.5) && !v.isKobo('5000') && !v.isKobo(Number.MAX_VALUE));
assert.ok(v.isIdemKey('3f2a9c4e-71bd-4a08') && !v.isIdemKey('short') && !v.isIdemKey('has space in key!!'));
assert.ok(v.isAccountNumber('0123456789') && !v.isAccountNumber('12345') && !v.isAccountNumber('01234567890'));
assert.deepEqual(v.parseAddress({ line1: ' 12 Ada Rd ', city: 'Warri', state: 'Delta', postalCode: '332001' }), { line1: '12 Ada Rd', city: 'Warri', state: 'Delta', postalCode: '332001' });
assert.equal(v.parseAddress({ line1: '12 Ada Rd', city: '', state: 'Delta', postalCode: '332001' }), null);
assert.equal(v.toIsoDate('1993-08-23'), '1993-08-23'); assert.equal(v.toIsoDate('23-Aug-1993'), '1993-08-23'); assert.equal(v.toIsoDate('garbage'), undefined);
assert.equal(v.toGender('male'), 'Male'); assert.equal(v.toGender('F'), 'Female');
assert.equal(mapTransferStatus('COMPLETED'), 'completed'); assert.equal(mapTransferStatus('FAILED'), 'failed');
assert.equal(mapTransferStatus('REVERSED'), 'failed'); assert.equal(mapTransferStatus('PENDING'), 'pending'); assert.equal(mapTransferStatus(undefined), 'pending');
console.log('ok  payout validation, name matching, status mapping');

// 11. Collections (payin.received -> verified against Anchor's PayIn) + webhook signature + transfer reference
const payinEvent = { data: { id: '1729-anc_py_et', type: 'payin.received', relationships: { payIn: { data: { id: '1733-anc_py', type: 'PayIn' } } } } };
assert.equal(payinIdFromEvent(payinEvent), '1733-anc_py');
assert.equal(payinIdFromEvent({ id: 'x', type: 'payin.received', relationships: { payIn: { data: { id: 'p9' } } } }), 'p9', 'flat (no data wrapper) form');
assert.equal(payinIdFromEvent({ data: { type: 'payin.received', relationships: {} } }), null);
const payinApi = (over: any = {}) => ({ data: { id: '1733-anc_py', type: 'PayIn', attributes: { amount: 300000, currency: 'NGN', status: 'COMPLETED', sessionId: 's1', ...over.attributes },
  relationships: { reservedAccount: { data: { id: '17629-anc_ra', type: 'ReservedAccount' } }, ...over.relationships } } });
const okP = parsePayin(payinApi())!;
assert.deepEqual({ a: okP.amountKobo, s: okP.status, r: okP.reservedAccountId }, { a: 300000, s: 'COMPLETED', r: '17629-anc_ra' });
checkPayin(okP);
assert.throws(() => checkPayin(parsePayin(payinApi({ attributes: { status: 'PENDING' } }))), /payin_not_completed/);
assert.throws(() => checkPayin(parsePayin(payinApi({ attributes: { currency: 'USD' } }))), /unsupported_currency/);
assert.throws(() => checkPayin(parsePayin(payinApi({ attributes: { amount: 10.5 } }))), /bad_amount/);
assert.throws(() => checkPayin(parsePayin(payinApi({ attributes: { amount: -1 } }))), /bad_amount/);
assert.throws(() => checkPayin(parsePayin(payinApi({ relationships: { reservedAccount: undefined } }))), /no_reserved_account/);
assert.throws(() => checkPayin(null), /payin_not_found/);
assert.equal(parsePayin({ data: { attributes: {} } }), null);
const ce = creditEntries({ amountKobo: 300000, userAcc: 'u', anchorAcc: 'a' });
assert.equal(ce.reduce((n, x) => n + x.amount, 0), 0);
const raw = JSON.stringify(payinEvent); const sec = 'tok1234567';
const good = Buffer.from(createHmac('sha1', sec).update(raw).digest('hex')).toString('base64');
assert.ok(anchorSignatureOk(raw, good, sec));
assert.ok(!anchorSignatureOk(raw + ' ', good, sec), 'tampered body rejected');
assert.ok(!anchorSignatureOk(raw, good, 'othertoken'), 'wrong secret rejected');
assert.ok(!anchorSignatureOk(raw, null, sec) && !anchorSignatureOk(raw, '', sec));
const ref = transferReference('3f2a9c4e-71bd-4a08-9c1d-0e5b6a7f8d21');
assert.ok(/^[a-z0-9]{32}$/.test(ref), 'Anchor requires lowercase alphanumeric references');
console.log('ok  payin collection checks, webhook signature, Anchor-safe transfer reference');

// 12. Buy flow: pricing, address safety, Breet error handling, float planning
assert.equal(quoteKobo(5000, 1600), 8_000_000);                         // $50 @ N1,600 = N80,000
assert.equal(quoteKobo(1234, 1623.456), Math.ceil(1234 * 1623.456));
assert.ok(Math.abs(withSpread(1600, 200) - 1632) < 1e-9);
assert.ok(quoteKobo(100, 1.0000001) >= 100, 'rounds up so we never undercharge');
assert.equal(v.parseUsdCents(50), 5000); assert.equal(v.parseUsdCents(10.25), 1025); assert.equal(v.parseUsdCents(0.1 + 0.2 > 0.3 ? 10.1 : 10.1), 1010);
assert.equal(v.parseUsdCents(10.001), null); assert.equal(v.parseUsdCents(-5), null); assert.equal(v.parseUsdCents('50'), null); assert.equal(v.parseUsdCents(NaN), null);
assert.ok(v.addressOk('TRC20', 'TJRabPrwbZy45sbavfcjinPJC18kjpRTv8'));
assert.ok(!v.addressOk('TRC20', '0x52908400098527886E0F7030069857D2E4169EE7'));
assert.ok(v.addressOk('BASE', '0x52908400098527886E0F7030069857D2E4169EE7'));
assert.ok(!v.addressOk('BASE', '0x5290840009852788'));
assert.ok(v.addressOk('SOL', '4Nd1mYQzvQJXkpDEn3eY6YyqHq4F8eQ3gZkZ6W6xvZnD'));
assert.ok(!v.addressOk('BTC', 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq'), 'unsupported network rejected, never guessed');
assert.ok(v.isUuid('3f2a9c4e-71bd-4a08-9c1d-0e5b6a7f8d21') && !v.isUuid('nope'));
// Breet send errors: only pre-debit rejections are refunded; everything ambiguous waits
assert.equal(bp.classifySendError(400, 'Duplicate withdrawal detected'), 'retry_later');
assert.equal(bp.classifySendError(400, 'Insufficient wallet balance'), 'float_low');
assert.equal(bp.classifySendError(422, 'Invalid wallet address for network'), 'refund');
assert.equal(bp.classifySendError(400, 'Amount below minimum'), 'refund');
for (const st of [0, 401, 403, 429, 500, 502]) assert.equal(bp.classifySendError(st, 'x'), 'unknown', `status ${st} must never refund`);
assert.equal(bp.mapWithdrawalStatus('completed'), 'completed');
for (const x of ['reversed', 'rejected', 'FAILED']) assert.equal(bp.mapWithdrawalStatus(x), 'failed');
for (const x of ['pending', 'processing', undefined]) assert.equal(bp.mapWithdrawalStatus(x), 'processing');
// Float planning
const base = { usd: 100, minUsd: 200, targetUsd: 1000, ngn: 2_000_000, rate: 1600, openBuys: 0, minutesSinceLast: 999 };
assert.deepEqual(planConversion(base), { action: 'convert', ngn: 1_440_000 });
assert.deepEqual(planConversion({ ...base, usd: 500 }), { action: 'none' });
assert.deepEqual(planConversion({ ...base, openBuys: 1 }), { action: 'wait' });
assert.deepEqual(planConversion({ ...base, minutesSinceLast: 5 }), { action: 'wait' });
assert.deepEqual(planConversion({ ...base, ngn: 600_000 }), { action: 'convert', ngn: 600_000 }, 'converts what it has');
assert.equal(planConversion({ ...base, ngn: 1000 }).action, 'ngn_low');
assert.ok(rateSane(1600, 1650) && !rateSane(1600, 1800) && !rateSane(1600, 0) && !rateSane(1600, NaN) && rateSane(undefined, 1500));
console.log('ok  buy pricing, address checks, Breet error handling, float planning');

// 13. Web security: HTTPS-only, CSRF, cookies, limiter fails closed
const post = (path: string, headers: Record<string, string> = {}, body = '{}') => app.request(`${BASE}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body });
const rawPost = (url: string) => app.request(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
assert.deepEqual(await (await rawPost('http://app.test/api/handshake')).json(), { error: 'https_required' }, 'plain HTTP refused');
assert.notDeepEqual(await (await rawPost('http://localhost/api/handshake')).json(), { error: 'https_required' }, 'localhost dev allowed');
assert.equal((await post('/api/handshake', { origin: 'https://evil.test' })).status, 403, 'cross-origin POST refused');
assert.equal((await post('/api/handshake', { 'sec-fetch-site': 'cross-site' })).status, 403, 'cross-site fetch refused');
assert.equal((await app.request(`${BASE}/api/handshake`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', origin: BASE }, body: 'a=1' })).status, 403, 'form posts refused');
assert.equal((await post('/api/handshake', { origin: BASE })).status, 400, 'same-origin passes CSRF (then fails body validation)');
assert.ok((await post('/api/handshake', { origin: BASE })).headers.get('strict-transport-security')?.includes('max-age=63072000'));
assert.equal((await post('/api/handshake', { origin: BASE })).headers.get('cache-control'), 'no-store');
rl.__setLimiterBackend(async () => false);
assert.equal((await post('/api/handshake', { origin: BASE }, JSON.stringify({ cp: 'x' }))).status, 429, 'limiter unavailable/exhausted => request refused');
rl.__setLimiterBackend(async () => true);
const ck = new Hono().get('/x', (c) => c.json({ o: cookieOptions(c, 100), n: cookieName(c, 'user'), a: cookieName(c, 'admin') }));
const co: any = await (await ck.request('https://app.test/x')).json();
assert.deepEqual(co.o, { httpOnly: true, secure: true, sameSite: 'Strict', path: '/', maxAge: 100 }); assert.equal(co.n, '__Host-sid'); assert.equal(co.a, '__Host-asid');
const dev: any = await (await ck.request('http://localhost/x')).json(); assert.equal(dev.o.secure, false); assert.equal(dev.n, 'sid');
console.log('ok  HTTPS enforced, CSRF layers, HSTS, cookie flags, limiter fails closed');

// 14. Passwords, admin TOTP, uploads
assert.equal(secu.passwordProblem('Tr0ub4dor&3xyz'), null);
for (const bad of ['short1', 'password1234', '1111111111', '12345678901', 'aaaaaaaaaaaa', 'x'.repeat(129), 42 as any]) assert.ok(secu.passwordProblem(bad), `rejects ${String(bad).slice(0, 12)}`);
assert.ok(secu.passwordProblem('janedoe-2024-xx', 'janedoe@mail.com'), 'contains the email name');
assert.equal(secu.normEmail('  Ada@Example.COM '), 'ada@example.com'); assert.equal(secu.normEmail('no-at-sign'), null); assert.equal(secu.normEmail('a b@c.co'), null); assert.equal(secu.normEmail(42), null);
{ // HIBP k-anonymity: only the 5-char prefix is sent; fail-open when unreachable
  process.env.PWNED_CHECK = 'on'; const sha = createHash('sha1').update('Tr0ub4dor&3xyz').digest('hex').toUpperCase(); const real = globalThis.fetch; let asked = '';
  globalThis.fetch = (async (u: string) => { asked = u; return new Response(`ABCDEF0123456789ABCDEF0123456789ABCDE:3\n${sha.slice(5)}:9001`); }) as typeof fetch;
  assert.equal(await secu.isPwned('Tr0ub4dor&3xyz'), true); assert.equal(asked, `https://api.pwnedpasswords.com/range/${sha.slice(0, 5)}`);
  globalThis.fetch = (async () => new Response('0000000000000000000000000000000000A:1')) as typeof fetch; assert.equal(await secu.isPwned('Tr0ub4dor&3xyz'), false);
  globalThis.fetch = (async () => { throw new Error('offline'); }) as typeof fetch; assert.equal(await secu.isPwned('anything'), false, 'fails open');
  globalThis.fetch = real; process.env.PWNED_CHECK = 'off';
}
const rfc = b32encode(Buffer.from('12345678901234567890'));                       // RFC 6238 test secret
for (const [t, code] of [[59, '287082'], [1111111109, '081804'], [1234567890, '005924'], [2000000000, '279037']] as const) assert.equal(hotp(b32decode(rfc), Math.floor(t / 30)), code);
assert.equal(verifyTotp(rfc, '287082', 0, 59_000), 1); assert.equal(verifyTotp(rfc, '287082', 1, 59_000), null, 'a code cannot be used twice');
assert.equal(verifyTotp(rfc, '000000', 0, 59_000), null); assert.equal(verifyTotp(rfc, '28708', 0, 59_000), null); assert.equal(verifyTotp(rfc, '287082', 0, 59_000 + 120_000), null, 'expired code refused');
assert.equal(verifyTotp(rfc, '287082', 0, 59_000 + 30_000), 1, 'one step of clock drift tolerated');
const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(900, 7), Buffer.from([0xff, 0xd9])]).toString('base64');
assert.ok(secu.validateSelfieJpeg(jpg).ok);
assert.ok(!secu.validateSelfieJpeg(Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(900), Buffer.from([0xff, 0xd9])]).toString('base64')).ok, 'PNG refused');
assert.ok(!secu.validateSelfieJpeg(Buffer.from('<svg onload=alert(1)>' + 'a'.repeat(900)).toString('base64')).ok, 'SVG/script refused');
assert.ok(!secu.validateSelfieJpeg(Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(900)]).toString('base64')).ok, 'truncated JPEG refused');
assert.ok(!secu.validateSelfieJpeg(Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(2_200_000), Buffer.from([0xff, 0xd9])]).toString('base64')).ok, 'oversize refused');
assert.ok(!secu.validateSelfieJpeg('not base64!!' + 'a'.repeat(1000)).ok);
console.log('ok  password policy + breach check, admin TOTP (RFC 6238), upload policy');

// 15. Key rotation, server-side pricing, and a source-code gate against injection / XSS patterns
{
  const rnd = () => Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64');
  const oldK = await rot.importDataKey(rnd()), newK = await rot.importDataKey(rnd());
  const stored = await rot.encryptWith(oldK, '22222222226', 'bvn');
  const r = await rot.rotateValue(oldK, newK, stored, 'bvn');
  assert.ok(r.changed && r.value !== stored); assert.equal(await rot.decryptWith(newK, r.value, 'bvn'), '22222222226');
  await assert.rejects(rot.decryptWith(oldK, r.value, 'bvn'), /./, 'old key can no longer read rotated data');
  const again = await rot.rotateValue(oldK, newK, r.value, 'bvn'); assert.ok(!again.changed && again.value === r.value, 're-running is a no-op');
  await assert.rejects(rot.rotateValue(oldK, newK, r.value, 'kyc'), /./, 'context binding is kept (a BVN blob cannot pose as KYC data)');
  // format parity with the app's own encryptor, both directions (so rotated rows stay readable by the running app)
  const cur = await rot.importDataKey(keys.DATA_KEY);
  assert.equal(await rot.decryptWith(cur, await encryptAtRest('abc', 'bvn'), 'bvn'), 'abc');
  assert.equal(await decryptAtRest(await rot.encryptWith(cur, 'xyz', 'kyc'), 'kyc'), 'xyz');
}
const ls = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? ls(p) : /\.(ts|tsx)$/.test(p) ? [p] : []; });
const srv = ls('server').map((f) => [f, readFileSync(f, 'utf8')] as const), web = ls('src').map((f) => [f, readFileSync(f, 'utf8')] as const);
for (const [f, t] of srv) {
  assert.ok(!/\.or\(|\.filter\(\s*['"`]|\.textSearch\(|\bsql`|\.query\(|\.execute\(|\$queryRaw/.test(t), `${f}: string-built or raw queries are forbidden (use bound filters / RPC parameters)`);
  assert.ok(!/\beval\(|new Function\(|child_process/.test(t), `${f}: no dynamic code execution`);
}
for (const [f, t] of web) assert.ok(!/dangerouslySetInnerHTML|\.innerHTML\s*=|document\.write|\beval\(|new Function\(/.test(t), `${f}: no XSS sinks`);
const buyRoute = readFileSync('server/routes/buy.ts', 'utf8'), wdRoute = readFileSync('server/routes/withdraw.ts', 'utf8');
for (const bad of ['input.ngn', 'input.rate', 'input.price', 'input.ngnKobo', 'input.fee']) assert.ok(!buyRoute.includes(bad) && !wdRoute.includes(bad), `price/fee must never come from the client (${bad})`);
assert.ok(/referenceRate\(\)/.test(buyRoute) && /withSpread\(/.test(buyRoute) && /quoteKobo\(/.test(buyRoute), 'quotes are priced on the server');
assert.ok(/request_buy/.test(buyRoute) && !/ngn_kobo:\s*input/.test(buyRoute), 'the debit comes from the stored quote, not the request');
console.log('ok  key rotation, server-side pricing, no injection or XSS sinks in source');

// 16. Assets page data + transaction detail screens
const rawAssets = [
  { id: 'a1', identifier: 'BTC', name: 'Bitcoin', symbol: 'BTC', network: 'Bitcoin', icon: 'https://assets.breet.io/BTC.png', txLink: 'https://blockchair.com/bitcoin/transaction/', minimum: 2, rate: { NGN: 1500 }, confirmations: 3 },
  { id: 'a2', identifier: 'TRX_USDT_S2UZ', name: 'USDT (Tron)', symbol: 'usdt', network: 'Tron', icon: 'https://assets.breet.io/USDT.png', minimum: 10, rate: { NGN: 1600 } },
  { id: 'a3', identifier: 'OLD', name: 'Retired coin', symbol: 'OLD', network: 'X', isActive: false, minimum: 1 },
  { id: 'a4', identifier: 'DOGE', name: 'Dogecoin', symbol: 'DOGE', network: 'Dogecoin', icon: 'javascript:alert(1)', txLink: 'http://insecure.example/tx/', minimum: 2 },
  { id: 'a5', identifier: 'USDC', name: 'USDC (Ethereum)', symbol: 'USDC', network: 'Ethereum', minimum: 5 }, null, { id: 'bad' }];
const mapped = bp.mapDepositAssets(rawAssets);
assert.deepEqual(mapped.map((a) => a.identifier), ['TRX_USDT_S2UZ', 'USDC', 'BTC', 'DOGE'], 'USDT, USDC, BTC first; inactive and malformed entries dropped');
assert.equal(mapped[0].symbol, 'USDT'); assert.equal(mapped[0].minimumUsd, 10); assert.equal(mapped[0].rateNgn, 1600);
assert.equal(mapped.find((a) => a.identifier === 'DOGE')!.icon, undefined, 'non-https / javascript: icon URLs are never passed on');
assert.equal(mapped.find((a) => a.identifier === 'DOGE')!.txLink, undefined);
assert.deepEqual(bp.mapDepositAssets(rawAssets, 'btc, usdc').map((a) => a.identifier), ['USDC', 'BTC'], 'allowlist by symbol');
assert.deepEqual(bp.mapDepositAssets(rawAssets, 'TRX_USDT_S2UZ').map((a) => a.identifier), ['TRX_USDT_S2UZ'], 'allowlist by identifier');
assert.deepEqual(bp.mapDepositAssets('nonsense' as any), []);
assert.equal(fmt.ngn(203104600), '₦2,031,046.00'); assert.equal(fmt.usd(1234.5), '$1,234.50'); assert.equal(fmt.crypto(0.00123456789, 'BTC'), '0.00123457 BTC');
assert.equal(fmt.crypto(1500, 'USDT'), '1,500 USDT'); assert.equal(fmt.maskTail('0123456789'), '••••6789'); assert.equal(fmt.shortRef('3f2a9c4e-71bd-4a08'), '3F2A9C4E');
const assetMap = new Map(mapped.map((a) => [a.identifier, a]));
const mkTx = (type: string, status = 'completed', meta: any = {}) => ({ entry: { id: 7, amount: 1000000, balance_after: 5000000, created_at: '2026-12-01T10:00:00Z' }, txn: { id: '3f2a9c4e-71bd-4a08-9c1d-0e5b6a7f8d21', type, status, meta }, assets: assetMap });
const sold = buildTxDetail(mkTx('sell', 'completed', { identifier: 'TRX_USDT_S2UZ', cryptoAmount: 100.5, usd: 100.5, rate: 1600, txHash: '0xabc123', grossKobo: 16080000, feeKobo: 80400, creditedKobo: 15999600 }));
assert.equal(sold.title, 'Crypto sold'); assert.equal(sold.asset?.symbol, 'USDT');
const lbl = (d: any, l: string) => d.rows.find((r: any) => r.label === l)?.value;
assert.equal(lbl(sold, 'Amount received'), '100.5 USDT'); assert.equal(lbl(sold, 'Value'), '$100.50'); assert.equal(lbl(sold, 'Rate'), '₦1,600.00 per $1');
assert.equal(lbl(sold, 'Converted to naira'), '₦160,800.00'); assert.equal(lbl(sold, 'Fee'), '₦804.00'); assert.equal(lbl(sold, 'Reference'), '3F2A9C4E');
assert.equal(sold.rows.find((r) => r.label === 'Transaction hash')?.copy, true); assert.equal(sold.explorerUrl, undefined, 'no explorer when the asset has no explorer link');
const btc = buildTxDetail(mkTx('sell', 'completed', { identifier: 'BTC', txHash: 'deadbeef' })); assert.equal(btc.explorerUrl, 'https://blockchair.com/bitcoin/transaction/deadbeef');
const dep = buildTxDetail(mkTx('deposit', 'completed', { sessionId: '1234567890abcdefXYZ', amountKobo: 1000000 }));
assert.equal(dep.title, 'Naira deposit'); assert.equal(lbl(dep, 'Amount'), '₦10,000.00'); assert.equal(lbl(dep, 'Bank reference'), '567890abcdefXYZ'.slice(-12));
const wd = buildTxDetail({ ...mkTx('withdrawal'), entry: { id: 8, amount: -2505000, balance_after: 1, created_at: '2026-12-01T10:00:00Z' }, withdrawal: { amount: 2500000, fee: 5000, status: 'completed', settled_at: '2026-12-01T10:05:00Z', bank: { bank_name: 'Access Bank', account_number: '0123456789', account_name: 'ADA OBI' } } });
assert.equal(lbl(wd, 'Amount sent'), '₦25,000.00'); assert.equal(lbl(wd, 'Total debited'), '₦25,050.00'); assert.equal(lbl(wd, 'Account number'), '••••6789'); assert.equal(lbl(wd, 'Bank'), 'Access Bank');
assert.ok(!JSON.stringify(wd).includes('0123456789'), 'the full account number never leaves the server');
const bu = buildTxDetail({ ...mkTx('buy', 'pending', { rate: 1632 }), buy: { usd_cents: 5000, ngn_kobo: 8160000, token: 'USDT', network: 'TRC20', address: 'TJRabPrwbZy45sbavfcjinPJC18kjpRTv8', status: 'pending', tx_hash: null } });
assert.equal(bu.title, 'Crypto purchase'); assert.equal(lbl(bu, 'Amount bought'), '$50.00'); assert.equal(lbl(bu, 'Naira paid'), '₦81,600.00'); assert.equal(lbl(bu, 'Sent to'), 'TJRabP…RTv8'); assert.equal(lbl(bu, 'Status'), 'Processing'); assert.ok(bu.note);
assert.ok(!JSON.stringify(bu).includes('TJRabPrwbZy45sbavfcjinPJC18kjpRTv8'), 'the full destination address is shortened');
assert.equal(lbl(buildTxDetail(mkTx('reversal', 'completed', { withdrawal: 'x' })), 'Reason'), 'Your withdrawal could not be completed');
assert.equal(lbl(buildTxDetail(mkTx('reversal', 'completed', { buy: 'x' })), 'Reason'), 'Your crypto purchase could not be completed');
assert.ok(buildTxDetail(mkTx('withdrawal', 'failed')).note?.includes('returned')); assert.equal(buildTxDetail(mkTx('whatever')).title, 'Transaction');
console.log('ok  assets list mapping (inactive dropped, safe URLs, allowlist, ordering) + transaction details for every type');

// 17. Notifications, levels, filters, statements, converter, alerts
const N = (kind: string, data: any, read: string | null = null) => formatNotification({ id: 5, kind, data, created_at: '2026-12-01T10:00:00Z', read_at: read });
assert.equal(N('txn', { type: 'deposit', status: 'completed', meta: { amountKobo: 5000000 } }).body, '₦50,000.00 was added to your balance.');
assert.equal(N('txn', { type: 'sell', status: 'completed', meta: { creditedKobo: 16000000 } }).title, 'Crypto sold');
assert.equal(N('txn', { type: 'withdrawal', status: 'completed', meta: { amount: 2500000 } }).title, 'Withdrawal successful');
const wf = N('txn', { type: 'withdrawal', status: 'failed', meta: { amount: 2500000 } }); assert.equal(wf.tone, 'bad'); assert.match(wf.body, /returned to your balance/);
assert.match(N('txn', { type: 'buy', status: 'completed', meta: { usd_cents: 5000, token: 'USDT' } }).body, /\$50\.00 of USDT/);
assert.equal(N('txn', { type: 'buy', status: 'failed', meta: {} }).title, 'Purchase failed');
assert.match(N('reward', { meta: { amountKobo: 100000, kind: 'welcome' } }).body, /₦1,000\.00 welcome bonus/); assert.match(N('reward', { meta: { amountKobo: 100000, kind: 'referral' } }).body, /referral bonus/);
const lg = N('security', { event: 'login', device: 'Chrome on Mac', ip: '102.89.*.*' }); assert.equal(lg.tone, 'warn'); assert.match(lg.body, /Chrome on Mac \(102\.89\.\*\.\*\)/);
assert.equal(N('security', { event: 'frozen' }).tone, 'bad'); assert.equal(N('security', { event: 'something_new' }).title, 'Security update');
assert.match(N('price_alert', { symbol: 'BTC', direction: 'above', target: 100000, price: 100250.5 }).body, /above \$100,000\.00 \(now \$100,250\.50\)/);
assert.equal(N('txn', { type: 'deposit', status: 'completed', meta: {} }).unread, true); assert.equal(N('txn', { type: 'deposit', status: 'completed', meta: {} }, '2026-12-01T11:00:00Z').unread, false);
assert.equal(N('mystery', {}).title, 'Notification', 'unknown kinds degrade safely');
assert.equal(devc.parseUa('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'), 'Safari on iPhone / iPad');
assert.equal(devc.parseUa('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36 Edg/120.0'), 'Edge on Windows'); assert.equal(devc.parseUa(null), 'Browser on Unknown device');
assert.equal(devc.maskIp('102.89.44.17'), '102.89.*.*'); assert.equal(devc.maskIp('2001:db8:85a3::8a2e'), '2001:db8:…'); assert.equal(devc.maskIp(''), 'unknown');
// levels
assert.equal(lv.pointsOf(30_000_000), 300); assert.equal(lv.pointsOf(99_999), 0); assert.equal(lv.pointsOf(-5), 0);
assert.equal(lv.levelFor(0).current.level, 1); assert.equal(lv.levelFor(499).current.level, 1); assert.equal(lv.levelFor(500).current.level, 2); assert.equal(lv.levelFor(30_000).current.level, 4);
const l2 = lv.levelFor(250); assert.equal(l2.next?.level, 2); assert.equal(l2.toNext, 250); assert.equal(Math.round(l2.progress * 100), 50); assert.equal(lv.levelFor(99_999).next, null); assert.equal(lv.levelFor(99_999).progress, 1);
assert.ok(lv.levelFor(5000).current.withdrawDailyKobo > lv.levelFor(0).current.withdrawDailyKobo, 'higher level => higher limit');
process.env.LEVELS_JSON = '[{"level":1,"name":"A","minPoints":0,"withdrawDailyKobo":100},{"level":2,"name":"B","minPoints":10,"withdrawDailyKobo":200}]'; assert.equal(lv.levels().length, 2); assert.equal(lv.levelFor(10).current.name, 'B');
process.env.LEVELS_JSON = '[{"level":"x"}]'; assert.equal(lv.levels().length, 4, 'a bad LEVELS_JSON falls back to the defaults'); delete process.env.LEVELS_JSON;
assert.equal(referralProgram().enabled, false); process.env.REFERRAL_BONUS_KOBO = '300000'; assert.deepEqual([referralProgram().enabled, referralProgram().referrerKobo], [true, 300000]); delete process.env.REFERRAL_BONUS_KOBO;
// history filters + statement periods + text hygiene + usernames
assert.deepEqual(v.parseHistoryFilter({}), { types: null, status: null, from: null, to: null, before: null });
assert.deepEqual(v.parseHistoryFilter({ types: ['sell', 'buy'], status: 'completed', before: 90 })?.types, ['sell', 'buy']);
const fr = v.parseHistoryFilter({ from: '2026-11-01', to: '2026-11-30' })!; assert.equal(fr.from, '2026-10-31T23:00:00.000Z', 'Nigerian midnight is 23:00 UTC'); assert.equal(fr.to, '2026-11-30T23:00:00.000Z', 'to-date is inclusive');
for (const bad of [{ types: ['hack'] }, { types: 'sell' }, { status: 'weird' }, { from: '01/11/2026' }, { from: '2026-13-45' }, { from: '2026-11-30', to: '2026-11-01' }, { before: -1 }, { before: 1.5 }, { types: new Array(9).fill('sell') }]) assert.equal(v.parseHistoryFilter(bad), null, JSON.stringify(bad));
const today = v.watToday(); assert.ok(v.parsePeriod('2026-01-01', today)); assert.equal(v.parsePeriod('2026-01-01', '2999-01-01'), null, 'no future dates');
assert.equal(v.parsePeriod('2024-01-01', '2026-01-01'), null, 'over 366 days refused'); assert.equal(v.parsePeriod('2026-02-01', '2026-01-01'), null); assert.equal(v.parsePeriod('x', 'y'), null); assert.equal(v.parsePeriod(20260101, today), null);
assert.equal(v.cleanText('  hi there \u0000\u0007 ', 3, 50), 'hi there'); assert.equal(v.cleanText('ab', 3, 50), null); assert.equal(v.cleanText('x'.repeat(51), 1, 50), null); assert.equal(v.cleanText(42, 1, 5), null);
assert.ok(v.usernameOk('ada_obi') && !v.usernameOk('ab') && !v.usernameOk('Ada') && !v.usernameOk('has space') && !v.usernameOk('admin') && !v.usernameOk('x'.repeat(21)) && !v.usernameOk("a';drop"));
// statements: totals reconcile, CSV is formula-safe, PDF is structurally valid
const ent = (i: number, amount: number, bal: number, type = 'deposit', status = 'completed') => ({ id: i, amount, balance_after: bal, created_at: `2026-11-0${i}T09:00:00Z`, type, status, meta: {}, txn_id: `3f2a9c4e-71bd-4a08-9c1d-00000000000${i}` });
const st = stm.buildStatement(100_000, [ent(1, 500_000, 600_000), ent(2, -250_000, 350_000, 'withdrawal'), ent(3, -100_000, 250_000, 'buy', 'pending'), ent(4, 100_000, 350_000, 'reversal')]);
assert.equal(st.credits, 600_000); assert.equal(st.debits, 350_000); assert.equal(st.closing, 350_000); assert.equal(st.opening + st.credits - st.debits, st.closing, 'opening + credits - debits = closing');
assert.equal(stm.buildStatement(777, []).closing, 777, 'empty period keeps the opening balance'); assert.equal(st.lines[2].description, 'Crypto purchase (pending)'); assert.equal(st.lines[0].reference, '3F2A9C4E');
assert.equal(stm.wat('2026-11-01T23:30:00Z'), '2026-11-02 00:30', 'dates are shown in Nigerian time');
const csv = stm.toCsv(st).split('\r\n'); assert.equal(csv.length, 6); assert.match(csv[1], /^2026-11-01 10:00,Naira deposit,3F2A9C4E,completed,,5000\.00,6000\.00$/); assert.match(csv[2], /,2500\.00,,3500\.00$/);
const evilCsv = stm.toCsv({ ...st, lines: [{ ...st.lines[0], description: '=HYPERLINK("http://evil")' }] }); assert.ok(evilCsv.includes(`"'=HYPERLINK(""http://evil"")"`), 'formula injection neutralised');
const pdf = stm.toPdf(st, { holder: 'Ọlá Ünal (test)', account: '9876543210', from: '2026-11-01', to: '2026-11-30', generated: '2026-12-01 10:00' }).toString('latin1');
assert.ok(pdf.startsWith('%PDF-1.4') && pdf.trimEnd().endsWith('%%EOF')); assert.ok(pdf.includes('Ola Unal \\(test\\)'), 'accents transliterated (and parentheses escaped), not turned into ?');
const xr = Number(/startxref\n(\d+)/.exec(pdf)![1]); assert.equal(pdf.slice(xr, xr + 4), 'xref', 'startxref points at the table');
const offs = [...pdf.slice(xr).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1])); assert.equal(offs.length, 7, "catalog, page tree, 3 fonts, content, page");
offs.forEach((o, i) => assert.ok(pdf.slice(o).startsWith(`${i + 1} 0 obj`), `xref entry ${i + 1} points at its object`));
// converter + price parsing + alerts
const calc = px.priceFromCalc({ NGNAmount: '160000', rate: '1600', cryptoAmount: '0.001' }, 100)!; assert.equal(calc.usdPerCoin, 100000); assert.equal(calc.ngnPerUsd, 1600);
assert.equal(px.priceFromCalc({ rate: 0, NGNAmount: 150000, cryptoAmount: 50 }, 100)!.ngnPerUsd, 1500, 'falls back to NGNAmount / sample'); assert.equal(px.priceFromCalc({ cryptoAmount: 0, rate: 1600 }, 100), null); assert.equal(px.priceFromCalc({}, 100), null);
const P = { usdPerCoin: 100_000, ngnPerUsd: 1600 };
assert.deepEqual(px.convert(P, 1, 'coin'), { usd: 100000, ngn: 160_000_000, coin: 1 }); assert.deepEqual(px.convert(P, 160_000, 'ngn'), { usd: 100, ngn: 160000, coin: 0.001 }); assert.deepEqual(px.convert(P, 50_000, 'usd'), { usd: 50000, ngn: 80_000_000, coin: 0.5 });
assert.equal(px.convert({ usdPerCoin: 1, ngnPerUsd: 1600 }, 100, 'usd').coin, 100);
assert.ok(px.crossed('above', 100, 100) && px.crossed('above', 101, 100) && !px.crossed('above', 99.9, 100) && px.crossed('below', 100, 100) && !px.crossed('below', 100.1, 100));
console.log('ok  notifications, levels, filters, statements (CSV + PDF structure), converter, price alerts');
console.log('\nALL SELF-TESTS PASSED');
