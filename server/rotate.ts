// Re-encryption helpers for key rotation. Same on-disk format as server/atrest.ts: "<nonce>.<ciphertext>", AAD "rest|<ctx>".
import { aesDec, aesEnc, bs, fromUtf8, subtle, unb64, utf8 } from '../shared/webcrypto.js';

export const importDataKey = (b64: string) => subtle.importKey('raw', bs(unb64(b64)), 'AES-GCM', false, ['encrypt', 'decrypt']);
export async function encryptWith(key: CryptoKey, plain: string, ctx: string) { const e = await aesEnc(key, utf8(plain), 'rest|' + ctx); return `${e.n}.${e.c}`; }
export async function decryptWith(key: CryptoKey, stored: string, ctx: string) { const [n, c] = stored.split('.'); return fromUtf8(await aesDec(key, { n, c }, 'rest|' + ctx)); }

// Idempotent: a value already under the NEW key is left alone, so an interrupted run can simply be re-run.
export async function rotateValue(oldKey: CryptoKey, newKey: CryptoKey, stored: string, ctx: string): Promise<{ value: string; changed: boolean }> {
  try { await decryptWith(newKey, stored, ctx); return { value: stored, changed: false }; } catch { /* not under the new key yet */ }
  return { value: await encryptWith(newKey, await decryptWith(oldKey, stored, ctx), ctx), changed: true };
}
