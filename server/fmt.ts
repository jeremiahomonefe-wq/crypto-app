// Display formatting done on the server so detail screens are built from one trusted source.
const ngnFmt = new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN' });
export const ngn = (kobo: number) => ngnFmt.format(kobo / 100);
export const usd = (n: number) => `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const crypto = (n: number, symbol = '') => `${Number(n.toFixed(8)).toLocaleString('en-US', { maximumFractionDigits: 8 })}${symbol ? ' ' + symbol : ''}`;
export const maskTail = (v: string) => `••••${v.slice(-4)}`;
export const shortRef = (id: string) => id.replace(/-/g, '').slice(0, 8).toUpperCase();
