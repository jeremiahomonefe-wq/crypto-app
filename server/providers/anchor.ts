// Anchor BaaS adapter, verified against docs.getanchor.co: Bank (NIP) Transfer, Reserved Accounts,
// Receiving Payment to Reserved Account, Account Numbers, Securing your Webhooks. Amounts are ALWAYS kobo.
// Anything marked CHECK is not shown in those pages: confirm in the sandbox before go-live.
import { env } from '../config.js';

export class AnchorError extends Error {
  constructor(public status: number, message = 'anchor_error') { super(message); this.name = 'AnchorError'; }
}

async function anchor(path: string, init: { method?: string; body?: unknown } = {}) {
  let res: Response;
  try {
    res = await fetch(`${process.env.ANCHOR_BASE_URL ?? 'https://api.sandbox.getanchor.co'}${path}`, {
      method: init.method ?? 'GET',
      headers: { 'x-anchor-key': env('ANCHOR_API_KEY'), 'Content-Type': 'application/json' },
      body: init.body ? JSON.stringify(init.body) : undefined,
      signal: AbortSignal.timeout(20_000),
    });
  } catch { throw new AnchorError(0, 'anchor_unreachable'); }       // status 0 = outcome unknown
  if (!res.ok) {
    // Log Anchor's own reason, with long numbers (BVN, account numbers) and emails masked.
    const why = (await res.text().catch(() => '')).replace(/\d{6,}/g, '***').replace(/[^\s"']+@[^\s"']+/g, '***').slice(0, 300);
    console.error('anchor failed', path.split('/').slice(0, 4).join('/'), res.status, why);
    throw new AnchorError(res.status);
  }
  return (await res.json().catch(() => ({}))) as any;
}
const one = (j: any) => (Array.isArray(j.data) ? j.data[0] : j.data);

export type Address = { line1: string; city: string; state: string; postalCode: string };

export async function createCustomer(i: {
  firstName: string; lastName: string; middleName?: string; email: string; phone: string;
  dob?: string; gender?: string; bvn: string; address: Address;
}): Promise<string> {
  const j = await anchor('/api/v1/customers', { method: 'POST', body: { data: {
    type: 'IndividualCustomer',
    attributes: {
      fullName: { firstName: i.firstName, lastName: i.lastName, middleName: i.middleName },
      email: i.email, phoneNumber: i.phone,
      address: { addressLine_1: i.address.line1, city: i.address.city, state: i.address.state,
                 postalCode: i.address.postalCode, country: 'NG' },
      identificationLevel2: { dateOfBirth: i.dob, gender: i.gender, bvn: i.bvn },
    },
  } } });
  return one(j).id;
}

// Returns 202: the account number arrives later by webhook. Anchor also auto-creates a virtual NUBAN.
export async function createDepositAccount(customerId: string): Promise<string> {
  const j = await anchor('/api/v1/accounts', { method: 'POST', body: { data: {
    type: 'DepositAccount', attributes: { productName: 'SAVINGS' },
    relationships: { customer: { data: { id: customerId, type: 'IndividualCustomer' } } },
  } } });
  return one(j).id;
}

// Option A: Reserved Accounts = one permanent account number per user. Payments settle into the
// payout/settlement account configured on your Anchor dashboard (set it to your Master Account).
// Single-request form: Anchor creates the customer from BVN + name + email. Docs: POST /pay/reserved-account.
// Requires Anchor's payment program to be enabled for your organisation (confirm for sandbox too).
export async function createReservedAccount(i: { provider: string; firstName: string; lastName: string; email: string; bvn: string }) {
  const j = await anchor('/pay/reserved-account', { method: 'POST', body: { data: {
    type: 'ReservedAccount',
    attributes: { provider: i.provider, customer: { individualCustomer: {
      fullName: { firstName: i.firstName, lastName: i.lastName }, email: i.email, bvn: i.bvn,
    } } },
  } } });
  const d = one(j); const a = d.attributes ?? {};
  return { id: String(d.id), accountNumber: String(a.accountNumber ?? ''), bankName: String(a.bank?.name ?? '') };
}

// The documented way to confirm a collection: fetch the PayIn from Anchor (never trust the webhook body).
export type Payin = { id: string; amountKobo: number; status: string; currency: string; reservedAccountId?: string; sessionId?: string };
export function parsePayin(j: any): Payin | null {
  const d = j?.data ?? j;
  const a = d?.attributes ?? {};
  const amount = typeof a.amount === 'string' ? Number(a.amount) : a.amount;
  if (typeof d?.id !== 'string' || typeof amount !== 'number') return null;
  return {
    id: d.id, amountKobo: amount, status: String(a.status ?? ''), currency: String(a.currency ?? ''),
    reservedAccountId: d.relationships?.reservedAccount?.data?.id, sessionId: a.sessionId,
  };
}
export async function getPayin(id: string): Promise<Payin | null> {
  return parsePayin(await anchor(`/pay/payin/${encodeURIComponent(id)}`));
}

export async function listBanks(): Promise<{ code: string; name: string }[]> {
  const j = await anchor('/api/v1/banks');
  return (j.data ?? []).map((b: any) => ({ code: String(b.attributes.nipCode), name: String(b.attributes.name) }));
}

// Name enquiry: always run before saving a payout destination.
export async function verifyAccount(bankCode: string, accountNumber: string) {
  const j = await anchor(`/api/v1/payments/verify-account/${encodeURIComponent(bankCode)}/${encodeURIComponent(accountNumber)}`);
  const a = one(j)?.attributes ?? {};
  return { accountName: String(a.accountName ?? ''), bankName: String(a.bank?.name ?? '') };
}

// Re-creating an existing counterparty returns the existing record (per docs), so this is idempotent.
export async function createCounterparty(i: { accountName: string; accountNumber: string; bankCode: string }): Promise<string> {
  const j = await anchor('/api/v1/counterparties', { method: 'POST', body: { data: {
    type: 'CounterParty', attributes: { ...i, verifyName: true },
  } } });
  return one(j).id;
}

// Balance lives on the account resource itself: availableBalance / ledgerBalance, in kobo.
export async function getBalanceKobo(accountId: string): Promise<number> {
  const j = await anchor(`/api/v1/accounts/${encodeURIComponent(accountId)}`);
  return Math.round(Number(j.data?.attributes?.availableBalance ?? NaN));
}

export type TransferState = 'completed' | 'failed' | 'pending';
export const mapTransferStatus = (s: unknown): TransferState => {
  const v = String(s ?? '').toUpperCase();
  if (v === 'COMPLETED' || v === 'SUCCESSFUL' || v === 'SUCCESS') return 'completed';
  if (v === 'FAILED' || v === 'REVERSED') return 'failed';
  return 'pending';
};

// `reference`: unique in OUR system, lowercase alphanumeric only, < 100 chars (Anchor dedupes on it).
export async function createNipTransfer(i: { amountKobo: number; reference: string; accountId: string; counterpartyId: string; reason: string }) {
  const j = await anchor('/api/v1/transfers', { method: 'POST', body: { data: {
    type: 'NIPTransfer',
    attributes: { amount: i.amountKobo, currency: 'NGN', reason: i.reason, reference: i.reference },
    relationships: {
      account: { data: { id: i.accountId, type: 'DepositAccount' } },
      counterParty: { data: { id: i.counterpartyId, type: 'CounterParty' } },
    },
  } } });
  const d = one(j);
  return { id: String(d.id), state: mapTransferStatus(d.attributes?.status) };
}

// Documented: GET /api/v1/transfers/verify/{transferId}. For a pending transfer Anchor re-queries the
// provider and updates its status, so this is both "fetch" and "reconcile".
export async function getTransfer(id: string) {
  const d = one(await anchor(`/api/v1/transfers/verify/${encodeURIComponent(id)}`));
  return { id: String(d.id), state: mapTransferStatus(d.attributes?.status) };
}

// Ledger of an Anchor account (reconciliation). Pagination params: CHECK.
export async function listAccountTransactions(accountId: string, page = 1, size = 50) {
  const j = await anchor(`/api/v1/transactions?accountId=${encodeURIComponent(accountId)}&page=${page}&size=${size}`);
  return (j.data ?? []) as any[];
}
