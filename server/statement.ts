// Account statements: a CSV for spreadsheets and a PDF for banks / visa offices. Built from the ledger, so the
// opening balance + credits - debits always equals the closing balance (and a test proves it).


export type Entry = { id: number; amount: number; balance_after: number; created_at: string; type: string; status: string; meta: any; txn_id: string };
export type Line = { date: string; description: string; reference: string; status: string; debit: number; credit: number; balance: number };
export type Statement = { lines: Line[]; opening: number; closing: number; credits: number; debits: number };

const DESC: Record<string, string> = { sell: 'Crypto sold', deposit: 'Naira deposit', withdrawal: 'Withdrawal to bank', buy: 'Crypto purchase', reversal: 'Refund', fee: 'Fee', reward: 'Reward' };
export const describe = (e: Pick<Entry, 'type' | 'status'>) => `${DESC[e.type] ?? 'Transaction'}${e.status === 'failed' ? ' (failed)' : e.status === 'pending' ? ' (pending)' : ''}`;

export function buildStatement(opening: number, entries: Entry[]): Statement {
  let credits = 0, debits = 0;
  const lines = entries.map((e) => {
    const credit = e.amount > 0 ? e.amount : 0, debit = e.amount < 0 ? -e.amount : 0; credits += credit; debits += debit;
    return { date: e.created_at, description: describe(e), reference: e.txn_id.replace(/-/g, '').slice(0, 8).toUpperCase(), status: e.status, debit, credit, balance: e.balance_after };
  });
  return { lines, opening, credits, debits, closing: lines.length ? lines[lines.length - 1].balance : opening };
}

// Spreadsheet-safe: a cell that starts with = + - @ is prefixed so Excel cannot treat it as a formula.
const cell = (v: string) => { const s = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v; return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const money = (k: number) => (k / 100).toFixed(2);
export function toCsv(st: Statement): string {
  const rows = [['Date (WAT)', 'Description', 'Reference', 'Status', 'Debit (NGN)', 'Credit (NGN)', 'Balance (NGN)'].join(',')];
  for (const l of st.lines) rows.push([cell(wat(l.date)), cell(l.description), l.reference, l.status, l.debit ? money(l.debit) : '', l.credit ? money(l.credit) : '', money(l.balance)].join(','));
  return rows.join('\r\n') + '\r\n';
}
// Nigeria is UTC+1 all year (no daylight saving).
export const wat = (iso: string) => new Date(new Date(iso).getTime() + 3_600_000).toISOString().replace('T', ' ').slice(0, 16);

// ---- minimal PDF writer (text only, built-in fonts: no dependency, no font files) ----
const esc = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\x20-\x7e]/g, '?').replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
const T = (f: string, size: number, x: number, y: number, s: string) => `BT /${f} ${size} Tf ${x} ${y} Td (${esc(s)}) Tj ET\n`;
const amt = (k: number) => (k === 0 ? '' : (k / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const col = (s: string, n: number, right = false) => (right ? s.slice(-n).padStart(n) : s.slice(0, n).padEnd(n));

export function toPdf(st: Statement, meta: { holder: string; account: string; from: string; to: string; generated: string }): Buffer {
  const W = 595, H = 842, M = 40, LH = 11;
  const rowText = (l: Line) => [col(wat(l.date), 16), col(l.description, 27), col(l.reference, 8), col(amt(l.debit), 15, true), col(amt(l.credit), 15, true), col(amt(l.balance), 16, true)].join(' ');
  const head = [col('Date (WAT)', 16), col('Description', 27), col('Ref', 8), col('Debit', 15, true), col('Credit', 15, true), col('Balance', 16, true)].join(' ');
  const pages: string[] = []; let c = '', y = 0, first = true;
  const newPage = () => {
    if (c) pages.push(c); c = ''; y = H - M;
    if (first) {
      c += T('F2', 18, M, y, 'Account statement'); y -= 22;
      c += T('F1', 10, M, y, `Account holder: ${meta.holder}`); y -= 14; c += T('F1', 10, M, y, `Naira account: ${meta.account}`); y -= 14;
      c += T('F1', 10, M, y, `Period: ${meta.from} to ${meta.to} (WAT)`); y -= 14; c += T('F1', 10, M, y, `Generated: ${meta.generated}`); y -= 22;
      c += T('F2', 10, M, y, `Opening balance: NGN ${amt(st.opening) || '0.00'}     Total credits: NGN ${amt(st.credits) || '0.00'}`); y -= 14;
      c += T('F2', 10, M, y, `Total debits: NGN ${amt(st.debits) || '0.00'}     Closing balance: NGN ${amt(st.closing) || '0.00'}`); y -= 24; first = false;
    }
    c += T('F3', 7.5, M, y, head); y -= 4; c += `0.5 w ${M} ${y} m ${W - M} ${y} l S\n`; y -= LH;
  };
  newPage();
  for (const l of st.lines) { if (y < M + 30) newPage(); c += T('F3', 7.5, M, y, rowText(l)); y -= LH; }
  if (!st.lines.length) c += T('F1', 10, M, y, 'No transactions in this period.');
  pages.push(c);

  const objs: string[] = [];                                   // objects are 1-indexed: 1 catalog, 2 pages, 3-5 fonts, then (content, page) pairs
  const kids = pages.map((_, i) => `${7 + i * 2} 0 R`).join(' ');
  objs.push('<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>', '<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>');
  pages.forEach((p, i) => {
    const foot = T('F1', 8, M, 24, `Page ${i + 1} of ${pages.length}`) + T('F1', 8, W - M - 150, 24, 'Statement generated electronically');
    const body = p + foot;
    objs.push(`<< /Length ${Buffer.byteLength(body, 'latin1')} >>\nstream\n${body}endstream`,
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >> >> /Contents ${6 + i * 2} 0 R >>`);
  });
  let out = '%PDF-1.4\n'; const offs: number[] = [];
  objs.forEach((o, i) => { offs.push(Buffer.byteLength(out, 'latin1')); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = Buffer.byteLength(out, 'latin1');
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offs.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('') + `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}
