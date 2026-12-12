// Field-level encryption for data stored in Postgres, plus keyed hashing.
import { aesEnc, aesDec, utf8, fromUtf8, subtle, bs } from '../shared/webcrypto.js';
import { dataKey, hmacKey } from './config.js';

export async function encryptAtRest(plain: string, ctx: string): Promise<string> {
  const e = await aesEnc(await dataKey(), utf8(plain), 'rest|' + ctx);
  return `${e.n}.${e.c}`;
}
export async function decryptAtRest(stored: string, ctx: string): Promise<string> {
  const [n, c] = stored.split('.');
  return fromUtf8(await aesDec(await dataKey(), { n, c }, 'rest|' + ctx));
}
export async function hmacHex(value: string): Promise<string> {
  const sig = new Uint8Array(await subtle.sign('HMAC', await hmacKey(), bs(utf8(value))));
  return [...sig].map((b) => b.toString(16).padStart(2, '0')).join('');
}
