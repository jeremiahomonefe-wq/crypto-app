import { subtle, unb64, bs } from '../shared/webcrypto.js';

export const env = (k: string): string => {
  const v = process.env[k];
  if (!v) throw new Error(`Missing env ${k}`);
  return v;
};
const memo = <T>(f: () => Promise<T>) => { let p: Promise<T> | undefined; return () => (p ??= f()); };
const aes = (name: string) => memo(() => subtle.importKey('raw', bs(unb64(env(name))), 'AES-GCM', false, ['encrypt', 'decrypt']));

export const ticketKey = aes('TICKET_KEY');   // wraps session keys into stateless tickets
export const dataKey = aes('DATA_KEY');       // encrypts BVN / KYC data at rest
export const hmacKey = memo(() =>
  subtle.importKey('raw', bs(unb64(env('HASH_KEY'))), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']));
export const sealPriv = memo(() =>
  subtle.importKey('jwk', JSON.parse(env('SEAL_PRIVATE_JWK')), { name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']));
export const signPriv = memo(() =>
  subtle.importKey('jwk', JSON.parse(env('SIGN_PRIVATE_JWK')), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']));
