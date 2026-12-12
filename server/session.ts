// Session handshake (ECDH P-256 + HKDF -> AES-256-GCM) and the envelope middleware.
// Stateless: the session key is wrapped into a "ticket" under TICKET_KEY, so no DB read per request.
import { createMiddleware } from 'hono/factory';
import {
  aesDec, aesEnc, b64, unb64, concat, deriveAesKey, ecdhKeyPair, exportRaw, importPub,
  rand, subtle, utf8, fromUtf8, bs, unseal, type Sealed,
} from '../shared/webcrypto.js';
import { ticketKey, signPriv, sealPriv } from './config.js';

const SESSION_TTL_MS = 60 * 60 * 1000;   // 1 hour
const CLOCK_WINDOW_MS = 30 * 1000;

export type Session = { key: CryptoKey; exp: number };
export type AppEnv = {
  Variables: { sess: Session; reqNonce: string; in: any; uid: string; adminRole?: 'admin' | 'viewer' };
};

export async function handshake(clientPubB64: string) {
  const clientPub = unb64(clientPubB64);
  const eph = await ecdhKeyPair();
  const salt = rand(32);
  const key = await deriveAesKey(eph.privateKey, await importPub(clientPub), salt, 'session-v1', true);
  const serverPub = await exportRaw(eph.publicKey);
  // Signed so the client can detect a TLS-terminating middlebox impersonating the server.
  const sig = new Uint8Array(await subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' }, await signPriv(), bs(concat(clientPub, serverPub, salt)),
  ));
  const exp = Date.now() + SESSION_TTL_MS;
  const raw = new Uint8Array(await subtle.exportKey('raw', key));
  const t = await aesEnc(await ticketKey(), utf8(JSON.stringify({ k: b64(raw), exp })), 'ticket');
  return { sp: b64(serverPub), s: b64(salt), sig: b64(sig), ticket: `${t.n}.${t.c}`, exp, st: Date.now() };
}

async function openTicket(ticket: string): Promise<Session> {
  const [n, c] = ticket.split('.');
  const { k, exp } = JSON.parse(fromUtf8(await aesDec(await ticketKey(), { n, c }, 'ticket')));
  const key = await subtle.importKey('raw', bs(unb64(k)), 'AES-GCM', false, ['encrypt', 'decrypt']);
  return { key, exp };
}

// Best-effort replay cache (per warm instance). The hard guarantee for money movement is the
// DB-enforced idempotency key; this cache plus the 30s clock window limits everything else.
const seen = new Map<string, number>();
function replayed(nonce: string): boolean {
  const now = Date.now();
  if (seen.size > 5000) for (const [k, t] of seen) if (now - t > 2 * CLOCK_WINDOW_MS) seen.delete(k);
  if (seen.has(nonce)) return true;
  seen.set(nonce, now);
  return false;
}

export const envelope = createMiddleware<AppEnv>(async (c, next) => {
  const ticket = c.req.header('x-ticket');
  const ts = Number(c.req.header('x-ts'));
  if (!ticket || !Number.isFinite(ts)) return c.json({ error: 'bad_session' }, 401);
  if (Math.abs(Date.now() - ts) > CLOCK_WINDOW_MS) return c.json({ error: 'bad_session' }, 401);

  let sess: Session;
  try { sess = await openTicket(ticket); } catch { return c.json({ error: 'bad_session' }, 401); }
  if (sess.exp < Date.now()) return c.json({ error: 'session_expired' }, 401);

  const path = new URL(c.req.url).pathname;
  let reqEnv: { n: string; c: string };
  let plain: { d?: unknown };
  try {
    reqEnv = JSON.parse(await c.req.text());
    plain = JSON.parse(fromUtf8(await aesDec(sess.key, reqEnv, `req|${c.req.method}|${path}|${ts}`)));
  } catch {
    return c.json({ error: 'bad_envelope' }, 400);
  }
  if (replayed(reqEnv.n)) return c.json({ error: 'replay' }, 409);

  c.set('sess', sess);
  c.set('reqNonce', reqEnv.n);
  c.set('in', plain.d ?? {});

  await next();

  // Encrypt whatever the route returned (including errors); bind it to this request's nonce.
  const body = await c.res.text();
  const out = await aesEnc(sess.key, utf8(body), `res|${path}|${reqEnv.n}`);
  c.res = new Response(JSON.stringify(out), {
    status: c.res.status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });
});

// Open a field the client sealed to the server's public key (BVN, selfie, PIN...).
export async function unsealField(v: unknown, ctx: string): Promise<string> {
  const s = v as Sealed;
  if (!s || typeof s.e !== 'string' || typeof s.s !== 'string' || typeof s.n !== 'string' || typeof s.c !== 'string') {
    throw new Error('bad_sealed');
  }
  return unseal(await sealPriv(), s, ctx);
}
