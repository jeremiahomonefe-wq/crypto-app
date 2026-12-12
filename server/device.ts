// Friendly device label + masked IP for the "where you are signed in" list and new-sign-in alerts.
export function parseUa(ua: string | null | undefined): string {
  const u = ua ?? '';
  const os = /iPhone|iPad/.test(u) ? 'iPhone / iPad' : /Android/.test(u) ? 'Android' : /Windows/.test(u) ? 'Windows' : /Mac OS X|Macintosh/.test(u) ? 'Mac' : /Linux/.test(u) ? 'Linux' : 'Unknown device';
  const br = /Edg\//.test(u) ? 'Edge' : /OPR\/|Opera/.test(u) ? 'Opera' : /Firefox\//.test(u) ? 'Firefox' : /Chrome\/|CriOS/.test(u) ? 'Chrome' : /Safari\//.test(u) ? 'Safari' : 'Browser';
  return `${br} on ${os}`;
}
export function maskIp(ip: string | null | undefined): string {
  const v = (ip ?? '').trim();
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(v)) return v.split('.').slice(0, 2).join('.') + '.*.*';
  if (v.includes(':')) return v.split(':').slice(0, 2).join(':') + ':…';
  return 'unknown';
}
