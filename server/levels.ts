// Levels come from trading volume (completed sells + buys): 1 point per N1,000. Higher levels raise the daily
// withdrawal limit. Override with LEVELS_JSON='[{"level":1,"name":"Starter","minPoints":0,"withdrawDailyKobo":50000000},...]'.
export type Level = { level: number; name: string; minPoints: number; withdrawDailyKobo: number };
const DEFAULT = (): Level[] => [
  { level: 1, name: 'Starter', minPoints: 0, withdrawDailyKobo: Number(process.env.WITHDRAW_DAILY_LIMIT_KOBO ?? 50_000_000) },
  { level: 2, name: 'Silver', minPoints: 500, withdrawDailyKobo: 200_000_000 },
  { level: 3, name: 'Gold', minPoints: 5_000, withdrawDailyKobo: 1_000_000_000 },
  { level: 4, name: 'Platinum', minPoints: 25_000, withdrawDailyKobo: 5_000_000_000 },
];
export function levels(): Level[] {
  try {
    const j = JSON.parse(process.env.LEVELS_JSON ?? '');
    const ok = Array.isArray(j) && j.length > 0 && j.every((l) => Number.isInteger(l.level) && typeof l.name === 'string' && Number.isFinite(l.minPoints) && Number.isSafeInteger(l.withdrawDailyKobo) && l.withdrawDailyKobo > 0);
    return ok ? [...j].sort((a, b) => a.minPoints - b.minPoints) : DEFAULT();
  } catch { return DEFAULT(); }
}
export const pointsOf = (volumeKobo: number) => Math.max(0, Math.floor(volumeKobo / 100_000));
export function levelFor(points: number, list = levels()) {
  let cur = list[0];
  for (const l of list) if (points >= l.minPoints) cur = l;
  const next = list.find((l) => l.minPoints > cur.minPoints) ?? null;
  const progress = next ? Math.min(1, (points - cur.minPoints) / (next.minPoints - cur.minPoints)) : 1;
  return { current: cur, next, progress, toNext: next ? next.minPoints - points : 0 };
}
