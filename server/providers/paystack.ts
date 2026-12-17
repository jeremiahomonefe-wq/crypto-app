// Paystack: Checkout for money in, Transfers for money out. Same function names as the old Anchor adapter. Amounts are kobo.
import { env } from '../config.js';
import { AnchorError, mapTransferStatus } from './anchor.js';

async function ps(path: string, body?: unknown): Promise<any> {
  let res: Response;
  try {
    res = await fetch(`https://api.paystack.co${path}`, { method: body ? 'POST' : 'GET', body: body ? JSON.stringify(body) : undefined,
      headers: { authorization: `Bearer ${env('PAYSTACK_SECRET_KEY')}`, 'content-type': 'application/json' }, signal: AbortSignal.timeout(20_000) });
  } catch { throw new AnchorError(0, 'paystack_unreachable'); }   // status 0 = outcome unknown
  const j: any = await res.json().catch(() => ({}));
  if (!res.ok || j.status === false) { console.error('paystack failed', path.split('?')[0], res.status, j.message); throw new AnchorError(res.status, 'paystack_error'); }
  return j.data;
}
const state = (s: string) => (s === 'success' ? 'completed' : mapTransferStatus(s));

export const initCheckout = (i: { email: string; amountKobo: number; reference: string; callbackUrl: string; userId: string }) =>
  ps('/transaction/initialize', { email: i.email, amount: i.amountKobo, currency: 'NGN', reference: i.reference, callback_url: i.callbackUrl,
    channels: ['card', 'bank_transfer', 'ussd', 'bank'], metadata: { uid: i.userId } });
export const verifyCheckout = (ref: string) => ps(`/transaction/verify/${encodeURIComponent(ref)}`);
export async function listBanks() { return ((await ps('/bank?currency=NGN')) as any[]).map((b) => ({ code: String(b.code), name: String(b.name) })); }
export async function verifyAccount(bankCode: string, accountNumber: string) {
  const d = await ps(`/bank/resolve?account_number=${encodeURIComponent(accountNumber)}&bank_code=${encodeURIComponent(bankCode)}`);
  const bankName = (await listBanks()).find((b) => b.code === bankCode)?.name ?? '';
  return { accountName: String(d.account_name ?? ''), bankName };
}
export async function createCounterparty(i: { accountName: string; accountNumber: string; bankCode: string }): Promise<string> {
  return (await ps('/transferrecipient', { type: 'nuban', name: i.accountName, account_number: i.accountNumber, bank_code: i.bankCode, currency: 'NGN' })).recipient_code;
}
export async function createNipTransfer(i: { amountKobo: number; reference: string; counterpartyId: string; reason: string; accountId?: string }) {
  const d = await ps('/transfer', { source: 'balance', amount: i.amountKobo, recipient: i.counterpartyId, reference: i.reference, reason: i.reason });
  return { id: String(d.transfer_code), state: state(d.status) };
}
export async function getTransfer(id: string) { const d = await ps(`/transfer/${encodeURIComponent(id)}`); return { id: String(d.transfer_code), state: state(d.status) }; }
export async function getBalanceKobo(): Promise<number> { return Number(((await ps('/balance')) as any[]).find((b) => b.currency === 'NGN')?.balance ?? NaN); }
