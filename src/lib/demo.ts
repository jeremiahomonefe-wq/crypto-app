// Offline preview data (npm run dev:demo). Never included in production builds.
import type { Api } from './api';
const ago = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
const entries = [
  { id: 9, amount: 54_300_000, balance_after: 184_532_050, created_at: ago(35), transactions: { type: 'sell', status: 'completed' } },
  { id: 8, amount: -25_000_000, balance_after: 130_232_050, created_at: ago(190), transactions: { type: 'withdrawal', status: 'completed' } },
  { id: 7, amount: -8_100_000, balance_after: 155_232_050, created_at: ago(60 * 26), transactions: { type: 'buy', status: 'pending' } },
  { id: 6, amount: 50_000_000, balance_after: 163_332_050, created_at: ago(60 * 52), transactions: { type: 'deposit', status: 'completed' } },
  { id: 5, amount: 8_100_000, balance_after: 113_332_050, created_at: ago(60 * 80), transactions: { type: 'reversal', status: 'completed' } },
  { id: 4, amount: -12_000_000, balance_after: 105_232_050, created_at: ago(60 * 120), transactions: { type: 'withdrawal', status: 'failed' } },
];
const A = (id: string, name: string, symbol: string, network: string, minimumUsd: number, rateNgn: number, received?: [number, number, number, number]) => ({
  id, identifier: id, name, symbol, network, minimumUsd, rateNgn, confirmations: 3,
  received: received ? { deposits: received[0], cryptoTotal: received[1], usdTotal: received[2], ngnKobo: received[3] } : { deposits: 0, cryptoTotal: 0, usdTotal: 0, ngnKobo: 0 } });
const ASSETS = [
  A('usdt-tron', 'USDT (Tron)', 'USDT', 'Tron', 10, 1618, [6, 1250.5, 1250.5, 201_600_000]), A('usdt-eth', 'USDT (Ethereum)', 'USDT', 'Ethereum', 20, 1618, [1, 300, 300, 48_540_000]),
  A('usdt-bsc', 'USDT (BNB Smart Chain)', 'USDT', 'BNB Smart Chain', 10, 1618), A('usdt-sol', 'USDT (Solana)', 'USDT', 'Solana', 10, 1618),
  A('usdc-eth', 'USDC (Ethereum)', 'USDC', 'Ethereum', 20, 1617, [2, 150, 150, 24_255_000]), A('usdc-base', 'USDC (Base)', 'USDC', 'Base', 5, 1617), A('usdc-sol', 'USDC (Solana)', 'USDC', 'Solana', 5, 1617),
  A('btc', 'Bitcoin', 'BTC', 'Bitcoin', 15, 1618, [2, 0.0042, 396.9, 64_230_000]), A('eth', 'Ethereum', 'ETH', 'Ethereum', 15, 1618), A('sol', 'Solana', 'SOL', 'Solana', 10, 1618),
  A('trx', 'Tron', 'TRX', 'Tron', 10, 1618), A('bnb', 'BNB', 'BNB', 'BNB Smart Chain', 10, 1618), A('ltc', 'Litecoin', 'LTC', 'Litecoin', 10, 1618), A('doge', 'Dogecoin', 'DOGE', 'Dogecoin', 10, 1618), A('ton', 'Toncoin', 'TON', 'TON', 10, 1618),
];
const DETAIL: Record<number, any> = {
  9: { type: 'sell', status: 'completed', title: 'Crypto sold', asset: { identifier: 'usdt-tron', symbol: 'USDT', name: 'USDT (Tron)', network: 'Tron' }, rows: [['Asset', 'USDT (Tron)'], ['Network', 'Tron'], ['Amount received', '335.2 USDT'], ['Value', '$335.20'], ['Rate', '₦1,620.00 per $1'], ['Converted to naira', '₦543,024.00'], ['Fee', '₦24.00'], ['Naira credited', '₦543,000.00'], ['Transaction hash', '0x4f9c1e7a5d02b8c3e91f6a07d4c2b85e1a93f7c60d28b4e5a1f09c37d6e2b814', true, true], ['Status', 'Completed'], ['Reference', '3F2A9C4E', true, true]] },
  8: { type: 'withdrawal', status: 'completed', title: 'Withdrawal', rows: [['Amount sent', '₦250,000.00'], ['Total debited', '₦250,000.00'], ['Bank', 'Access Bank'], ['Account name', 'ADA OBI'], ['Account number', '••••4412', true], ['Completed', '5 Dec 2026, 14:07'], ['Status', 'Completed'], ['Reference', '8C1D0E5B', true, true]] },
  7: { type: 'buy', status: 'pending', title: 'Crypto purchase', note: 'This is still being processed. It will update here automatically.', asset: { identifier: 'usdt-tron', symbol: 'USDT', name: 'USDT', network: 'TRC20' }, rows: [['Asset', 'USDT (TRC20)'], ['Amount bought', '$50.00'], ['Rate', '₦1,620.00 per $1'], ['Naira paid', '₦81,000.00'], ['Sent to', 'TJRabP…RTv8', true], ['Status', 'Processing'], ['Reference', '7A4E19D2', true, true]] },
  6: { type: 'deposit', status: 'completed', title: 'Naira deposit', rows: [['Amount', '₦500,000.00'], ['Method', 'Bank transfer to your naira account'], ['Bank reference', '000014231204', true, true], ['Status', 'Completed'], ['Reference', '5B91C0AA', true, true]] },
  5: { type: 'reversal', status: 'completed', title: 'Refund', rows: [['Amount refunded', '₦81,000.00'], ['Reason', 'Your crypto purchase could not be completed'], ['Status', 'Completed'], ['Reference', '2D7F66E1', true, true]] },
  4: { type: 'withdrawal', status: 'failed', title: 'Withdrawal', note: 'This did not go through. Anything debited has been returned to your balance.', rows: [['Amount sent', '₦120,000.00'], ['Bank', 'Access Bank'], ['Account number', '••••4412', true], ['Status', 'Failed'], ['Reference', '91C3B7F0', true, true]] },
};
const wait = <T,>(v: T, ms = 350) => new Promise<T>((r) => setTimeout(() => r(v), ms));
const R = <T,>(data: T, status = 200) => wait({ status, data });

export const demoApi: Api = {
  sealField: async (v) => v,
  async call(path: string, d: any = {}): Promise<any> {
    switch (path) {
      case '/api/auth/me': return R({ userId: 'demo' });
      case '/api/admin/auth/me': return R({ userId: 'demo', role: 'admin' });
      case '/api/admin/overview': return R({ system: { ext_anchor: -92_400_000_00, ext_breet: -31_150_000_00, fx_clearing: 8_120_000_00, revenue_fees: 1_460_000_00 }, user_liabilities: 99_300_000_00, users: 1284, verified: 1107, frozen: 3, withdrawals_open: 4, withdrawals_review: 1, buys_open: 6, buys_review: 1, alerts_open: 2, webhooks_failed: 1, rate: { rate: 1618.4, at: ago(42) }, conversions: [{ ngn_kobo: 80_000_000_00, usd_cents: 4_943_000, rate: 1618.4, accepted: true, created_at: ago(42) }, { ngn_kobo: 40_000_000_00, usd_cents: 2_410_000, rate: 1659.3, accepted: false, created_at: ago(60 * 30) }] });
      case '/api/admin/review/list': return R({ withdrawals: [{ id: '3f2a9c4e-71bd-4a08-9c1d-0e5b6a7f8d21', user_id: 'u1', amount: 25_000_000, fee: 0, status: 'pending', created_at: ago(95), needs_review: true, review_note: 'no_transfer_id_after_30m' }], buys: [{ id: '8c1d0e5b-6a7f-4a08-9c1d-3f2a9c4e71bd', user_id: 'u2', token: 'USDT', network: 'TRC20', usd_cents: 15_000, ngn_kobo: 24_480_000, status: 'pending', created_at: ago(400), needs_review: false, review_note: 'float_low' }], webhooks: [{ id: 41, provider: 'anchor', event_id: 'ev_9', status: 'failed', attempts: 3, last_error: 'over_cap_review', received_at: ago(180) }] });
      case '/api/admin/alerts/list': return R({ alerts: [{ id: 9, kind: 'usd_float_low', detail: { usd: 112.4, minUsd: 200 }, created_at: ago(55), acknowledged_at: null }, { id: 8, kind: 'breet_ngn_mismatch', detail: { diffKobo: -450000 }, created_at: ago(60 * 20), acknowledged_at: ago(60 * 19) }] });
      case '/api/admin/review/check': return R({ provider: 'unknown' });
      case '/api/admin/users/search': return R({ users: [{ id: 'a1b2c3d4-0000-4000-8000-000000000001', full_name: 'ADA OBI', kyc_status: 'verified', frozen: false, bvn_last4: '4821', created_at: ago(9000) }] });
      case '/api/admin/users/get': return R({ profile: { id: 'a1b2c3d4-0000-4000-8000-000000000001', full_name: 'ADA OBI', kyc_status: 'verified', bvn_last4: '4821', frozen: false }, balanceKobo: 184_532_050, virtualAccount: { account_number: '9876543210', bank_name: '9 Payment Service Bank' }, withdrawals: [], buys: [], entries });
      case '/api/admin/support/list': return R({ tickets: [{ id: 't1', user_id: 'u1', name: 'ADA OBI', category: 'support', subject: 'Deposit not showing yet', status: 'open', updated_at: ago(12) }, { id: 't2', user_id: 'u2', name: 'TUNDE BELLO', category: 'suggestion', subject: 'Add dark mode on the web', status: 'answered', updated_at: ago(60 * 9) }, { id: 't3', user_id: 'u3', name: 'CHIOMA EZE', category: 'account_deletion', subject: 'Account deletion request', status: 'open', updated_at: ago(60 * 30) }] });
      case '/api/admin/support/thread': return R({ ticket: { id: 't1', user_id: 'u1', category: 'support', subject: 'Deposit not showing yet', status: 'open', created_at: ago(30) }, name: 'ADA OBI', messages: [{ id: 1, author: 'user', body: 'I sent 150 USDC an hour ago and it is not credited yet.', created_at: ago(30) }] });
      case '/api/admin/audit/list': return R({ rows: [{ id: 3, admin_id: 'f00dcafe-0000', action: 'settle.withdrawal.failed', target: '3f2a9c4e', detail: { reason: 'Anchor dashboard shows no transfer', provider: 'unknown', acknowledged: true }, ip: '102.89.0.1', created_at: ago(120) }, { id: 2, admin_id: 'f00dcafe-0000', action: 'alert.ack', target: '8', detail: {}, ip: '102.89.0.1', created_at: ago(60 * 19) }] });
      case '/api/kyc/status': return R({ status: 'verified', name: 'ADA OBI', bvnLast4: '4821', virtualAccount: { accountNumber: '9876543210', bankName: '9 Payment Service Bank' } });
      case '/api/pin/status': return R({ hasPin: true });
      case '/api/wallet/overview': { const t: string[] | undefined = d.types; const st: string | undefined = d.status; return R({ balanceKobo: 184_532_050, entries: entries.filter((e) => (!t || t.includes(e.transactions.type)) && (!st || e.transactions.status === st)) }); }
      case '/api/notify/summary': return R({ unread: 2 });
      case '/api/notify/list': return R({ more: false, items: [
        { id: 6, title: 'Crypto sold', body: 'Your deposit was converted and ₦543,000.00 was added to your balance.', tone: 'ok', icon: 'sell', unread: true, createdAt: ago(35), page: 'history' },
        { id: 5, title: 'New sign-in', body: 'Chrome on Mac (102.89.*.*). If this was not you, change your password and sign out other devices.', tone: 'warn', icon: 'shield', unread: true, createdAt: ago(80), page: 'security' },
        { id: 4, title: 'Withdrawal successful', body: '₦250,000.00 is on its way to your bank.', tone: 'ok', icon: 'withdraw', unread: false, createdAt: ago(190), page: 'history' },
        { id: 3, title: 'Reward received', body: '₦3,000.00 referral bonus was added to your balance.', tone: 'ok', icon: 'gift', unread: false, createdAt: ago(60 * 30), page: 'rewards' },
        { id: 2, title: 'BTC price alert', body: 'BTC is above $95,000.00 (now $95,420.10).', tone: 'info', icon: 'alert', unread: false, createdAt: ago(60 * 52), page: 'alerts' },
        { id: 1, title: 'Withdrawal failed', body: '₦120,000.00 was returned to your balance.', tone: 'bad', icon: 'withdraw', unread: false, createdAt: ago(60 * 80), page: 'history' }] });
      case '/api/notify/read': return R({ ok: true });
      case '/api/account/setup': return R({ percent: 67, steps: [{ key: 'identity', label: 'Verify your identity', done: true }, { key: 'pin', label: 'Create your transaction PIN', done: true }, { key: 'bank', label: 'Add a payout bank account', done: true }, { key: 'deposit', label: 'Make your first deposit', done: true }, { key: 'address', label: 'Save a crypto address', done: false, action: 'accounts' }, { key: 'username', label: 'Claim your username', done: false, action: 'profile' }] });
      case '/api/account/profile': return R({ name: 'ADA OBI', username: null, email: 'ada@example.com', kyc: 'verified', bvnLast4: '4821', memberSince: ago(60 * 24 * 120), level: 2, levelName: 'Silver', points: 1840 });
      case '/api/account/rewards': return R({ points: 1840, volumeKobo: 184_000_000, level: { level: 2, name: 'Silver' }, next: { level: 3, name: 'Gold', toNext: 3160 }, progress: 0.3, benefits: [{ level: 1, name: 'Starter', minPoints: 0, withdrawDailyKobo: 50_000_000 }, { level: 2, name: 'Silver', minPoints: 500, withdrawDailyKobo: 200_000_000 }, { level: 3, name: 'Gold', minPoints: 5000, withdrawDailyKobo: 1_000_000_000 }, { level: 4, name: 'Platinum', minPoints: 25000, withdrawDailyKobo: 5_000_000_000 }],
        referral: { code: 'K7Q2M9XD4A', link: 'https://app.example.com/?ref=K7Q2M9XD4A', referred: 5, rewarded: 3, earnedKobo: 900_000, program: { enabled: true, referrerKobo: 300_000, refereeKobo: 100_000, minVolumeKobo: 50_000_000 } } });
      case '/api/account/sessions': return R({ sessions: [{ handle: 'a1b2c3d4e5f6', device: 'Chrome on Mac', ip: '102.89.*.*', lastSeen: ago(1), current: true }, { handle: '0f9e8d7c6b5a', device: 'Safari on iPhone / iPad', ip: '105.112.*.*', lastSeen: ago(60 * 5), current: false }] });
      case '/api/wallet/addresses': return R({ addresses: [{ identifier: 'usdt-tron', name: 'USDT (Tron)', symbol: 'USDT', network: 'Tron', address: 'TJRabPrwbZy45sbavfcjinPJC18kjpRTv8' }, { identifier: 'btc', name: 'Bitcoin', symbol: 'BTC', network: 'Bitcoin', address: 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq' }] });
      case '/api/wallet/statement': return R({ filename: 'statement_demo.pdf', mime: 'application/pdf', dataB64: 'JVBERi0xLjQK', count: 42, truncated: false });
      case '/api/tools/convert': { const a = ASSETS.find((x) => x.id === d.assetId) ?? ASSETS[0]; const usdPerCoin = a.symbol === 'BTC' ? 95420.1 : a.symbol === 'ETH' ? 3480.25 : 1; const ngnPerUsd = 1618; const usd = d.from === 'usd' ? d.amount : d.from === 'ngn' ? d.amount / ngnPerUsd : d.amount * usdPerCoin; return R({ usd: +usd.toFixed(2), ngn: +(usd * ngnPerUsd).toFixed(2), coin: +(usd / usdPerCoin).toFixed(8), usdPerCoin, ngnPerUsd, symbol: a.symbol }); }
      case '/api/tools/prices': return R({ prices: [['usdt-tron', 1.0, 0.01], ['usdc-eth', 1.0, -0.02], ['btc', 95420.1, 2.41], ['eth', 3480.25, -1.18], ['sol', 188.4, 4.9], ['trx', 0.241, -0.6], ['bnb', 612.3, 0.8], ['ltc', 98.7, 1.2], ['doge', 0.39, -3.4], ['ton', 5.62, 0.3]].map(([id, usd, ch]) => { const a = ASSETS.find((x) => x.id === id)!; return { id: a.id, identifier: a.id, name: a.name, symbol: a.symbol, network: a.network, usd, ngn: (usd as number) * 1618, change24h: ch }; }) });
      case '/api/tools/alerts/list': return R({ alerts: [{ id: 2, identifier: 'btc', symbol: 'BTC', name: 'Bitcoin', direction: 'above', target_usd: 100000, created_at: ago(300), triggered_at: null }, { id: 1, identifier: 'eth', symbol: 'ETH', name: 'Ethereum', direction: 'below', target_usd: 3000, created_at: ago(9000), triggered_at: ago(60 * 52) }] });
      case '/api/support/info': return R({ email: 'support@example.com', whatsapp: '+2348000000000', hours: 'Online 8am to 10pm', termsUrl: 'https://example.com/terms', privacyUrl: 'https://example.com/privacy' });
      case '/api/support/list': return R({ tickets: [{ id: '3f2a9c4e-71bd-4a08-9c1d-0e5b6a7f8d21', category: 'support', subject: 'Deposit not showing yet', status: 'answered', updated_at: ago(40) }, { id: '8c1d0e5b-6a7f-4a08-9c1d-3f2a9c4e71bd', category: 'support', subject: 'Change my payout bank', status: 'closed', updated_at: ago(60 * 70) }] });
      case '/api/support/thread': return R({ ticket: { id: d.id, category: 'support', subject: 'Deposit not showing yet', status: 'answered', created_at: ago(120) }, messages: [{ id: 1, author: 'user', body: 'Hi, I sent 150 USDC (Ethereum) an hour ago and it has not been credited.', created_at: ago(120) }, { id: 2, author: 'admin', body: 'Hello Ada. Your deposit has 2 of 3 network confirmations. It will be credited automatically within a few minutes.', created_at: ago(40) }] });
      case '/api/wallet/assets': return R({ assets: ASSETS });
      case '/api/wallet/asset': { const a = ASSETS.find((x) => x.id === d.id) ?? ASSETS[0]; const { received, ...asset } = a; return R({ asset, received, address: received.deposits > 0 ? 'TJRabPrwbZy45sbavfcjinPJC18kjpRTv8' : null,
        deposits: received.deposits > 0 ? [{ entryId: 9, amountKobo: 54_300_000, createdAt: ago(35), crypto: 335.2 }, { entryId: 6, amountKobo: 16_200_000, createdAt: ago(60 * 52), crypto: 100 }] : [] }); }
      case '/api/wallet/transaction': { const e = entries.find((x) => x.id === d.id); const x = DETAIL[d.id]; return x && e ? R({ id: e.id, type: x.type, status: x.status, title: x.title, note: x.note, asset: x.asset, amountKobo: e.amount, balanceAfterKobo: e.balance_after, createdAt: e.created_at, reference: 'DEMO',
        explorerUrl: x.type === 'sell' ? 'https://tronscan.org/#/transaction/demo' : undefined, rows: x.rows.map(([label, value, mono, copy]: any) => ({ label, value, mono, copy })) }) : R({ error: 'not_found' }, 404); }
      case '/api/wallet/deposit-address': return R({ address: 'TJRabPrwbZy45sbavfcjinPJC18kjpRTv8', minimumUsd: 10, confirmations: 3 });
      case '/api/buy/assets': return R({ assets: [{ token: 'USDT', network: 'TRC20' }, { token: 'USDC', network: 'BASE' }] });
      case '/api/buy/quote': return R({ quoteId: '3f2a9c4e-71bd-4a08-9c1d-0e5b6a7f8d21', usd: d.usd, ngnKobo: Math.ceil(d.usd * 100 * 1632), rate: 1632, expiresAt: new Date(Date.now() + 60_000).toISOString(), networkFeeUsd: 1 });
      case '/api/buy/destinations': return R({ destinations: [{ id: 'd1', token: 'USDT', network: 'TRC20', addressHint: 'TJRabP…Rtv8', usableAt: ago(600) }, { id: 'd2', token: 'USDT', network: 'TRC20', addressHint: 'TXyz1a…9Qk2', usableAt: new Date(Date.now() + 20 * 3_600_000).toISOString() }] });
      case '/api/withdraw/destinations': return R({ destinations: location.search.includes('nobank') ? [] : [{ id: 'w1', bankName: 'Access Bank', accountLast4: '4412', accountName: 'ADA OBI', usableAt: ago(600) }] });
      case '/api/withdraw/banks': return R({ banks: [{ code: '000014', name: 'Access Bank' }, { code: '000013', name: 'GTBank' }, { code: '000004', name: 'United Bank for Africa' }, { code: '000016', name: 'First Bank' }, { code: '000015', name: 'Zenith Bank' }] });
      case '/api/buy/status': case '/api/withdraw/status': return R({ status: 'completed' });
      default: return R({ id: 'demo', status: 'pending', ok: true, usableAt: new Date(Date.now() + 24 * 3_600_000).toISOString() });
    }
  },
};
