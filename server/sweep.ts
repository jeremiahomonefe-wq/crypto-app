import { db } from './db.js';
import { processBreetEvent } from './breet-sell.js';
import { processAnchorEvent } from './webhooks/anchor.js';
import { sweepWithdrawals } from './withdraw.js';
import { sweepBuys } from './buy.js';
import { runFloat } from './float.js';
import { snapshotPrices, checkAlerts } from './prices.js';

// One cron function runs every recurring job (keeps the Vercel function count low).
export async function runSweep() {
  const cutoff = new Date(Date.now() - 2 * 60_000).toISOString();
  const { data } = await db().from('webhook_events').select('id,provider')
    .in('provider', ['breet', 'anchor']).in('status', ['received', 'failed']).lt('attempts', 10)
    .lt('received_at', cutoff).order('received_at').limit(40);
  for (const r of data ?? []) await (r.provider === 'breet' ? processBreetEvent(r.id) : processAnchorEvent(r.id));
  const withdrawals = await sweepWithdrawals();
  const buys = await sweepBuys();
  await db().rpc('purge_security_tables');
  const float = await runFloat().catch((e) => ({ error: String((e as Error).message).slice(0, 100) }));
  // Independent jobs: one failing never blocks the others.
  const jobs: Record<string, unknown> = {};
  const job = async (k: string, f: () => Promise<unknown>) => { try { jobs[k] = await f(); } catch { jobs[k] = 'error'; } };
  await job('prices', snapshotPrices); await job('alerts', checkAlerts);
  await job('referrals', async () => (await db().rpc('process_referrals', {
    p_bonus_referrer: Number(process.env.REFERRAL_BONUS_KOBO ?? 0), p_bonus_referee: Number(process.env.REFERRAL_WELCOME_KOBO ?? 0),
    p_min_volume: Number(process.env.REFERRAL_MIN_VOLUME_KOBO ?? 50_000_000), p_monthly_cap: Number(process.env.REFERRAL_MONTHLY_CAP ?? 20) })).data);
  return { events: data?.length ?? 0, withdrawals, buys, float, jobs };
}
