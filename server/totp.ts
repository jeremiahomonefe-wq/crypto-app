// RFC 6238 TOTP (SHA-1, 6 digits, 30 s) for admin accounts. Secrets are encrypted at rest by the caller.
import { createHmac, randomBytes } from 'node:crypto';

const ALPHA = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export const b32encode = (b: Buffer) => { let bits = '', out = ''; for (const x of b) bits += x.toString(2).padStart(8, '0'); for (let i = 0; i < bits.length; i += 5) out += ALPHA[parseInt(bits.slice(i, i + 5).padEnd(5, '0'), 2)]; return out; };
export const b32decode = (s: string) => { let bits = ''; for (const ch of s.replace(/=+$/, '').toUpperCase()) bits += ALPHA.indexOf(ch).toString(2).padStart(5, '0'); const out = []; for (let i = 0; i + 8 <= bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8), 2)); return Buffer.from(out); };

export const newSecret = () => b32encode(randomBytes(20));
export function hotp(secret: Buffer, counter: number, digits = 6) {
  const msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(counter));
  const h = createHmac('sha1', secret).update(msg).digest(); const o = h[h.length - 1] & 15;
  return String(((h[o] & 0x7f) << 24 | h[o + 1] << 16 | h[o + 2] << 8 | h[o + 3]) % 10 ** digits).padStart(digits, '0');
}
// Returns the matched time step (so the caller can refuse to accept it twice) or null. Window = +/- 1 step.
export function verifyTotp(secretB32: string, code: string, lastStep: number, now = Date.now()): number | null {
  if (!/^\d{6}$/.test(code)) return null;
  const secret = b32decode(secretB32), step = Math.floor(now / 30_000);
  for (const s of [step - 1, step, step + 1]) if (s > lastStep && hotp(secret, s) === code) return s;
  return null;
}
export const otpauthUri = (email: string, secretB32: string, issuer = 'Wallet Admin') =>
  `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(email)}?secret=${secretB32}&issuer=${encodeURIComponent(issuer)}&digits=6&period=30`;
