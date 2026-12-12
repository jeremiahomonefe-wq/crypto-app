// Browser client for the encrypted API. Session key is a non-extractable CryptoKey held in memory
// only (never localStorage). Every call is POST + AES-256-GCM envelope; sensitive fields are
// additionally sealed to the server's public key.
import {
  aesDec, aesEnc, b64, concat, deriveAesKey, ecdhKeyPair, exportRaw, importPub,
  seal, subtle, unb64, utf8, fromUtf8, bs,
} from '../shared/webcrypto.js';

export type ClientConfig = {
  apiBase?: string;
  signPub: JsonWebKey;          // pinned server signing key (VITE_SIGN_PUB_JWK)
  sealPub: string;              // server sealing public key, base64 raw (VITE_SEAL_PUB)
};

export function createSecureClient(cfg: ClientConfig) {
  const base = cfg.apiBase ?? '';
  let sess: { key: CryptoKey; ticket: string; exp: number } | null = null;
  let skew = 0;                                   // server clock - client clock

  async function doHandshake() {
    const eph = await ecdhKeyPair();
    const cp = await exportRaw(eph.publicKey);
    const r = await fetch(`${base}/api/handshake`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ cp: b64(cp) }),
    });
    if (!r.ok) throw new Error('handshake_failed');
    const j = await r.json();
    const sp = unb64(j.sp), salt = unb64(j.s);
    const pub = await subtle.importKey('jwk', cfg.signPub, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    const ok = await subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pub, bs(unb64(j.sig)), bs(concat(cp, sp, salt)));
    if (!ok) throw new Error('handshake_signature_invalid');   // possible man-in-the-middle
    skew = j.st - Date.now();
    sess = { key: await deriveAesKey(eph.privateKey, await importPub(sp), salt, 'session-v1', false), ticket: j.ticket, exp: j.exp };
  }

  async function call<T = any>(path: string, data: unknown = {}, retried = false): Promise<{ status: number; data: T }> {
    if (!sess || sess.exp - (Date.now() + skew) < 60_000) await doHandshake();
    const s = sess!;
    const ts = Date.now() + skew;
    const env = await aesEnc(s.key, utf8(JSON.stringify({ d: data })), `req|POST|${path}|${Math.round(ts)}`);
    const r = await fetch(base + path, {
      method: 'POST', cache: 'no-store', credentials: 'same-origin',
      headers: { 'content-type': 'application/json', 'x-ticket': s.ticket, 'x-ts': String(Math.round(ts)) },
      body: JSON.stringify(env),
    });
    const j = await r.json();
    if (j && typeof j.n === 'string' && typeof j.c === 'string') {
      const plain = fromUtf8(await aesDec(s.key, j, `res|${path}|${env.n}`));   // fails if tampered or mismatched
      return { status: r.status, data: JSON.parse(plain) };
    }
    if (!retried && (j?.error === 'bad_session' || j?.error === 'session_expired')) {
      sess = null;
      return call(path, data, true);
    }
    return { status: r.status, data: j };
  }

  const sealField = (value: string, ctx: string) => seal(unb64(cfg.sealPub), value, ctx);

  return {
    call, sealField,
    // Convenience wrappers: the BVN and selfie never leave the browser unsealed.
    async verifyKyc(bvn: string, selfieBase64: string, address?: { line1: string; city: string; state: string; postalCode: string }) {
      return call('/api/kyc/verify', { bvn: await sealField(bvn, 'bvn'), selfie: await sealField(selfieBase64, 'selfie'), address });
    },
    async setPin(pin: string, current?: string) {
      return call('/api/pin/set', {
        pin: await sealField(pin, 'pin'),
        current: current ? await sealField(current, 'pin-current') : undefined,
      });
    },
    async addDestination(bankCode: string, accountNumber: string, pin: string) {
      return call('/api/withdraw/destinations/add', { bankCode, accountNumber: await sealField(accountNumber, 'account'), pin: await sealField(pin, 'pin') });
    },
    async requestWithdrawal(destinationId: string, amountKobo: number, pin: string, key = crypto.randomUUID()) {
      // Reuse the SAME key when retrying a failed network call: it makes the request idempotent.
      return call('/api/withdraw/request', { destinationId, amountKobo, key, pin: await sealField(pin, 'pin') });
    },
    quoteBuy: (asset: string, usd: number) => call('/api/buy/quote', { asset, usd }),
    async addCryptoDestination(asset: string, address: string, pin: string) {
      return call('/api/buy/destinations/add', { asset, address: await sealField(address, 'address'), pin: await sealField(pin, 'pin') });
    },
    async executeBuy(quoteId: string, destinationId: string, pin: string, key = crypto.randomUUID()) {
      return call('/api/buy/execute', { quoteId, destinationId, key, pin: await sealField(pin, 'pin') });   // reuse `key` on retry
    },
    kycStatus: () => call('/api/kyc/status'),
    pinStatus: () => call('/api/pin/status'),
    endSession() { sess = null; },
  };
}
