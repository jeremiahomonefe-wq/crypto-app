// After you move naira between Anchor and Breet by bank transfer, record it so the ledger and the
// float reconciliation stay correct:
//   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... npx tsx scripts/record-rebalance.ts anchor_to_breet 500000 <bank-reference>
// amount is in NAIRA. The reference makes it idempotent: running twice with the same reference is harmless.
import { createClient } from '@supabase/supabase-js';
const [direction, naira, ref] = process.argv.slice(2);
if (!['anchor_to_breet', 'breet_to_anchor'].includes(direction) || !(Number(naira) > 0) || !ref) {
  throw new Error('usage: record-rebalance.ts <anchor_to_breet|breet_to_anchor> <naira> <reference>');
}
const sb = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
const { error } = await sb.rpc('record_rebalance', { p_direction: direction, p_amount: Math.round(Number(naira) * 100), p_ref: ref });
if (error) throw new Error(error.message);
console.log(`recorded ${direction}: N${naira} (${ref})`);
