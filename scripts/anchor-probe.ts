// Run against the Anchor SANDBOX to check the few things the docs do not pin down.
//   ANCHOR_API_KEY=... ANCHOR_TREASURY_ACCOUNT_ID=... npx tsx scripts/anchor-probe.ts
// Prints raw JSON. Sandbox only: uses Anchor's sample BVN. Paste any surprises back for adjustment.
const base = process.env.ANCHOR_BASE_URL ?? 'https://api.sandbox.getanchor.co';
const key = process.env.ANCHOR_API_KEY, acct = process.env.ANCHOR_TREASURY_ACCOUNT_ID;
if (!key || !acct) throw new Error('set ANCHOR_API_KEY and ANCHOR_TREASURY_ACCOUNT_ID');
if (!/sandbox/.test(base)) throw new Error('refusing to run against production');

async function call(label: string, path: string, body?: unknown) {
  const r = await fetch(base + path, { method: body ? 'POST' : 'GET', headers: { 'x-anchor-key': key!, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  console.log(`\n=== ${label}  [${r.status}]  ${path}`);
  console.log(JSON.stringify(await r.json().catch(() => ({})), null, 2).slice(0, 2500));
}
await call('master account (check attributes.availableBalance, kobo)', `/api/v1/accounts/${acct}`);
await call('banks (check attributes.nipCode)', '/api/v1/banks');
await call('verify account (docs sample)', '/api/v1/payments/verify-account/000014/0000000010');
await call('RESERVED ACCOUNT (single request). 403/404 = payment program not enabled for you: ask Anchor', '/pay/reserved-account', { data: { type: 'ReservedAccount',
  attributes: { provider: process.env.ANCHOR_RESERVED_PROVIDER ?? 'ninepsb', customer: { individualCustomer: {
    fullName: { firstName: 'Probe', lastName: 'Tester' }, email: 'probe@example.com', bvn: '22222222226' } } } } });
console.log('\nNext: simulate a transfer into that reserved account in the sandbox dashboard, then check:');
console.log("  select payload from webhook_events where provider='anchor' order by id desc limit 5;");
console.log('Expect type "payin.received" with relationships.payIn.data.id; then GET /pay/payin/<id> should show status COMPLETED.');
export {};
