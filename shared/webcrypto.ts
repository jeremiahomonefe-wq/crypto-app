// Isomorphic WebCrypto helpers (browser + Node 20+). No secrets live here.
export const subtle: SubtleCrypto = globalThis.crypto.subtle;
const te = new TextEncoder();
const td = new TextDecoder();

export const utf8 = (s: string) => te.encode(s);
export const fromUtf8 = (u: Uint8Array) => td.decode(u);
export const rand = (n: number) => globalThis.crypto.getRandomValues(new Uint8Array(n));
export const bs = (u: Uint8Array) => u as unknown as BufferSource;

export function b64(u: Uint8Array): string {
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
}
export const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
export function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

export type Enc = { n: string; c: string };                      // AES-GCM nonce + ciphertext
export type Sealed = Enc & { e: string; s: string };             // + ephemeral pubkey + salt

export const ecdhKeyPair = () =>
  subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']) as Promise<CryptoKeyPair>;
export const exportRaw = async (k: CryptoKey) => new Uint8Array(await subtle.exportKey('raw', k));
export const importPub = (raw: Uint8Array) =>
  subtle.importKey('raw', bs(raw), { name: 'ECDH', namedCurve: 'P-256' }, true, []);

export async function deriveAesKey(priv: CryptoKey, pub: CryptoKey, salt: Uint8Array, info: string, extractable = false) {
  const bits = await subtle.deriveBits({ name: 'ECDH', public: pub }, priv, 256);
  const hk = await subtle.importKey('raw', bits, 'HKDF', false, ['deriveKey']);
  return subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: bs(salt), info: bs(utf8(info)) },
    hk, { name: 'AES-GCM', length: 256 }, extractable, ['encrypt', 'decrypt'],
  );
}

export async function aesEnc(key: CryptoKey, data: Uint8Array, aad: string): Promise<Enc> {
  const iv = rand(12);
  const ct = new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv: bs(iv), additionalData: bs(utf8(aad)) }, key, bs(data)));
  return { n: b64(iv), c: b64(ct) };
}
export async function aesDec(key: CryptoKey, e: Enc, aad: string): Promise<Uint8Array> {
  return new Uint8Array(await subtle.decrypt(
    { name: 'AES-GCM', iv: bs(unb64(e.n)), additionalData: bs(utf8(aad)) }, key, bs(unb64(e.c)),
  ));
}

// Sealed box (ECIES): anyone with the server's public key can seal; only the server can open.
// `ctx` (e.g. "bvn") is authenticated, so a sealed BVN cannot be replayed as a PIN.
export async function seal(serverPubRaw: Uint8Array, plaintext: string, ctx: string): Promise<Sealed> {
  const eph = await ecdhKeyPair();
  const salt = rand(16);
  const key = await deriveAesKey(eph.privateKey, await importPub(serverPubRaw), salt, 'seal-v1');
  const e = await aesEnc(key, utf8(plaintext), 'seal|' + ctx);
  return { ...e, e: b64(await exportRaw(eph.publicKey)), s: b64(salt) };
}
export async function unseal(serverPriv: CryptoKey, sb: Sealed, ctx: string): Promise<string> {
  const key = await deriveAesKey(serverPriv, await importPub(unb64(sb.e)), unb64(sb.s), 'seal-v1');
  return fromUtf8(await aesDec(key, sb, 'seal|' + ctx));
}
