export type Address = { line1: string; city: string; state: string; postalCode: string };

const s = (v: unknown, min: number, max: number) => typeof v === 'string' && v.trim().length >= min && v.trim().length <= max;

export function parseAddress(a: any): Address | null {
  if (!a || !s(a.line1, 3, 120) || !s(a.city, 2, 80) || !s(a.state, 2, 60) || !s(a.postalCode, 3, 10)) return null;
  return { line1: a.line1.trim(), city: a.city.trim(), state: a.state.trim(), postalCode: a.postalCode.trim() };
}
export const isIdemKey = (k: unknown): k is string => typeof k === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(k);
export const isKobo = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n > 0;
export const isAccountNumber = (v: string) => /^\d{10}$/.test(v);
export const isBankCode = (v: string) => /^\d{3,6}$/.test(v);
export const maskLast4 = (v: string) => v.slice(-4);

// Dojah / BVN dates arrive in several shapes; Anchor wants YYYY-MM-DD.
export function toIsoDate(raw?: string): string | undefined {
  if (!raw) return undefined;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  const d = new Date(raw.replace(/-/g, ' '));
  return Number.isNaN(d.getTime()) ? undefined : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export const toGender = (g?: string): string | undefined =>
  g ? (/^m/i.test(g) ? 'Male' : /^f/i.test(g) ? 'Female' : undefined) : undefined;

// Crypto address format checks (cheap, local). Irreversible sends: unknown networks are rejected outright.
export function addressOk(network: string, a: string): boolean {
  const n = network.toUpperCase();
  if (n === 'TRC20' || n === 'TRX') return /^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(a);
  if (['ERC20', 'BEP20', 'BSC', 'BASE', 'POLYGON', 'ARBITRUM', 'OPTIMISM'].includes(n)) return /^0x[0-9a-fA-F]{40}$/.test(a);
  if (['SOL', 'SOLANA', 'SPL'].includes(n)) return /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a);
  return false;
}
export function parseUsdCents(v: unknown): number | null {
  if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) return null;
  const cents = Math.round(v * 100);
  return Math.abs(cents - v * 100) < 1e-6 && Number.isSafeInteger(cents) ? cents : null;   // at most 2 decimals
}
export const isUuid = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

// ---- history filters + statement periods (dates are Nigerian calendar days, UTC+1) ----
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const dayStart = (d: string) => { const t = new Date(`${d}T00:00:00+01:00`); return Number.isNaN(t.getTime()) || t.toISOString().slice(0, 10) === 'Invalid' ? null : t; };
export const watToday = () => new Date(Date.now() + 3_600_000).toISOString().slice(0, 10);
const TYPES = ['deposit', 'withdrawal', 'sell', 'buy', 'reversal', 'reward'];
export function parseHistoryFilter(i: any): { types: string[] | null; status: string | null; from: string | null; to: string | null; before: number | null } | null {
  const f = i ?? {};
  const types = f.types === undefined || f.types === null ? null : Array.isArray(f.types) && f.types.length <= 6 && f.types.every((t: unknown) => typeof t === 'string' && TYPES.includes(t)) ? (f.types as string[]) : undefined;
  const status = f.status === undefined || f.status === null ? null : ['completed', 'pending', 'failed'].includes(f.status) ? (f.status as string) : undefined;
  const d = (v: unknown, end = false) => { if (v === undefined || v === null || v === '') return null; if (typeof v !== 'string' || !DAY.test(v)) return undefined; const t = dayStart(v); if (!t) return undefined; return new Date(t.getTime() + (end ? 86_400_000 : 0)).toISOString(); };
  const from = d(f.from), to = d(f.to, true);
  const before = f.before === undefined || f.before === null ? null : Number.isSafeInteger(f.before) && f.before > 0 ? (f.before as number) : undefined;
  if (types === undefined || status === undefined || from === undefined || to === undefined || before === undefined) return null;
  if (from && to && from >= to) return null;
  return { types, status, from, to, before };
}
export function parsePeriod(from: unknown, to: unknown): { from: string; to: string; label: [string, string] } | null {
  if (typeof from !== 'string' || typeof to !== 'string' || !DAY.test(from) || !DAY.test(to)) return null;
  const a = dayStart(from), b = dayStart(to); if (!a || !b || a > b || to > watToday()) return null;
  if ((b.getTime() - a.getTime()) / 86_400_000 > 366) return null;
  return { from: a.toISOString(), to: new Date(b.getTime() + 86_400_000).toISOString(), label: [from, to] };
}
export const cleanText = (v: unknown, min: number, max: number): string | null => {
  if (typeof v !== 'string') return null;
  const s = v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
  return s.length >= min && s.length <= max ? s : null;
};
const RESERVED = new Set(['admin', 'administrator', 'support', 'help', 'wallet', 'breet', 'anchor', 'dojah', 'root', 'system', 'official', 'staff', 'security', 'moderator', 'team', 'service']);
export const usernameOk = (u: unknown): u is string => typeof u === 'string' && /^[a-z0-9_]{3,20}$/.test(u) && !RESERVED.has(u);

// Anchor wants an 11 digit Nigerian number such as 08012345678.
export function ngPhone(v: unknown): string | null {
  const d = String(v ?? '').replace(/[\s()-]/g, '').replace(/^\+?234/, '0');
  return /^0[789]\d{9}$/.test(d) ? d : null;
}
