import { db } from './db.js';

// One open alert per kind per 6 hours (no spam). Read them with:
//   select * from ops_alerts where acknowledged_at is null order by id desc;
export async function alert(kind: string, detail: Record<string, unknown> = {}) {
  const since = new Date(Date.now() - 6 * 3_600_000).toISOString();
  const { data } = await db().from('ops_alerts').select('id').eq('kind', kind).is('acknowledged_at', null).gt('created_at', since).limit(1);
  if (!data?.length) await db().from('ops_alerts').insert({ kind, detail });
}
