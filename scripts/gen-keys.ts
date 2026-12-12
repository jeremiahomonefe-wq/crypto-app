import { subtle, b64, rand, exportRaw } from '../shared/webcrypto.js';

export async function generateKeys(): Promise<Record<string, string>> {
  const seal = (await subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair;
  const sign = (await subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair;
  return {
    TICKET_KEY: b64(rand(32)),
    DATA_KEY: b64(rand(32)),
    HASH_KEY: b64(rand(32)),
    SEAL_PRIVATE_JWK: JSON.stringify(await subtle.exportKey('jwk', seal.privateKey)),
    SIGN_PRIVATE_JWK: JSON.stringify(await subtle.exportKey('jwk', sign.privateKey)),
    VITE_SEAL_PUB: b64(await exportRaw(seal.publicKey)),
    VITE_SIGN_PUB_JWK: JSON.stringify(await subtle.exportKey('jwk', sign.publicKey)),
  };
}

if (process.argv[1]?.endsWith('gen-keys.ts')) {
  const k = await generateKeys();
  console.log('# Paste into Vercel env vars (Production + Preview). NEVER commit these. Back them up in a password manager.');
  for (const [name, v] of Object.entries(k)) console.log(`${name}=${v.startsWith('{') ? `'${v}'` : v}`);
}
