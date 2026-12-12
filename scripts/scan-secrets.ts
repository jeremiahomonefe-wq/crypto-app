// Secret scanner. Works on the working tree, on the built bundle, and on the ENTIRE git history.
//   npx tsx scripts/scan-secrets.ts                 working tree
//   npx tsx scripts/scan-secrets.ts --dist          built browser bundle (must contain no secrets)
//   npx tsx scripts/scan-secrets.ts --history       every commit on every branch (finds keys you deleted but git still holds)
//   add  --env .env.production  to ALSO flag any exact value from that file (catches keys with no recognisable shape)
// Exit code 1 if anything is found. Matches are redacted in the output.
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';

type Hit = { rule: string; where: string; line: number; sample: string; critical: boolean };
const redact = (s: string) => (s.length <= 8 ? '****' : `${s.slice(0, 4)}…${s.slice(-2)} (${s.length} chars)`);
const PLACEHOLDER = /^(x+|0+|1+|your[-_a-z]*|example|changeme|placeholder|process\.env.*|<.*>|\$\{.*\}|\.\.\.|null|undefined|test|none)$/i;

const RULES: { name: string; re: RegExp; critical: boolean; ok?: (m: RegExpExecArray) => boolean }[] = [
  { name: 'private key block', re: /-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY-----/g, critical: true },
  { name: 'Supabase service_role JWT', critical: true, re: /eyJ[A-Za-z0-9_-]{10,}\.(eyJ[A-Za-z0-9_-]{10,})\.[A-Za-z0-9_-]{10,}/g,
    ok: (m) => { try { return JSON.parse(Buffer.from(m[1], 'base64url').toString()).role === 'service_role'; } catch { return false; } } },
  { name: 'private JWK (d parameter)', re: /"d"\s*:\s*"[A-Za-z0-9_-]{40,}"/g, critical: true },
  { name: 'Stripe/Paystack-style secret key', re: /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}/g, critical: true },
  { name: 'AWS access key id', re: /\bAKIA[0-9A-Z]{16}\b/g, critical: true },
  { name: 'GitHub token', re: /\bgh[pousr]_[A-Za-z0-9]{36,}\b/g, critical: true },
  { name: 'Slack token', re: /\bxox[baprs]-[A-Za-z0-9-]{10,}/g, critical: true },
  { name: 'secret-looking assignment', critical: true,
    re: /(?:secret|token|api[_-]?key|passw(?:or)?d|private[_-]?key|service[_-]?role|signing[_-]?key|webhook[_-]?secret|app[_-]?secret)[\w"']{0,24}\s*[:=]\s*["'`]?([A-Za-z0-9_\-+/=.]{24,})["'`]?/gi,
    ok: (m) => !PLACEHOLDER.test(m[1]) && !/^(.)\1+$/.test(m[1]) && new Set(m[1]).size >= 8 && !/^[a-z]+([A-Z][a-z]+)+$/.test(m[1]) && !m[1].includes('.js') },
];
const SKIP_DIR = new Set(['node_modules', '.git', 'dist', '.vercel']);
const SKIP_FILE = /(package-lock\.json|\.png|\.jpg|\.ico|\.woff2?|\.zip|\.example)$/;

function scanText(text: string, where: string, hits: Hit[], envValues: string[]) {
  const lines = text.split('\n');
  lines.forEach((ln, i) => {
    if (ln.length > 20_000) ln = ln.slice(0, 20_000);
    for (const r of RULES) {
      r.re.lastIndex = 0; let m: RegExpExecArray | null;
      while ((m = r.re.exec(ln))) { if (!r.ok || r.ok(m)) hits.push({ rule: r.name, where, line: i + 1, sample: redact(m[1] ?? m[0]), critical: r.critical }); if (m.index === r.re.lastIndex) r.re.lastIndex++; }
    }
    for (const v of envValues) if (ln.includes(v)) hits.push({ rule: 'exact value from env file', where, line: i + 1, sample: redact(v), critical: true });
  });
}
function walk(dir: string, out: string[] = []) {
  for (const f of readdirSync(dir)) {
    if (SKIP_DIR.has(f)) continue; const p = join(dir, f);
    statSync(p).isDirectory() ? walk(p, out) : !SKIP_FILE.test(p) && out.push(p);
  }
  return out;
}

const args = process.argv.slice(2);
const envFile = args.includes('--env') ? args[args.indexOf('--env') + 1] : undefined;
const envValues = envFile && existsSync(envFile)
  ? readFileSync(envFile, 'utf8').split('\n').map((l) => l.replace(/^[^=]+=/, '').trim().replace(/^['"]|['"]$/g, '')).filter((v) => v.length >= 12 && !PLACEHOLDER.test(v) && !v.startsWith('{') && !v.startsWith('http')) : [];
const hits: Hit[] = [];

if (args.includes('--history')) {
  const out = execFileSync('git', ['log', '--all', '-p', '--no-color', '--format=@@COMMIT %H %ad', '--date=short'], { maxBuffer: 1 << 30 }).toString();
  let commit = '', file = '';
  for (const raw of out.split('\n')) {
    if (raw.startsWith('@@COMMIT ')) { commit = raw.slice(9); continue; }
    if (raw.startsWith('+++ b/')) { file = raw.slice(6); continue; }
    if (raw.startsWith('+') && !raw.startsWith('+++') && !SKIP_FILE.test(file) && !file.includes('node_modules/')) scanText(raw.slice(1), `${commit.slice(0, 10)}:${file}`, hits, envValues);   // added lines only
  }
} else if (args.includes('--dist')) {
  if (!existsSync('dist')) throw new Error('run `npm run build` first');
  const files: string[] = []; const w = (d: string) => readdirSync(d).forEach((f) => { const p = join(d, f); statSync(p).isDirectory() ? w(p) : /\.(js|css|html|map)$/.test(p) && files.push(p); }); w('dist');
  for (const f of files) {
    const t = readFileSync(f, 'utf8'); scanText(t, f, hits, envValues);
    for (const bad of ['SUPABASE_SERVICE_ROLE_KEY', 'BREET_APP_SECRET', 'ANCHOR_API_KEY', 'DOJAH_SECRET_KEY', 'SEAL_PRIVATE_JWK', 'SIGN_PRIVATE_JWK', 'TICKET_KEY', 'DATA_KEY', 'HASH_KEY', 'supabase.co', '@supabase'])
      if (t.includes(bad)) hits.push({ rule: 'server-only name present in browser bundle', where: f, line: 0, sample: bad, critical: true });
  }
} else {
  for (const f of walk('.')) { try { scanText(readFileSync(f, 'utf8'), f, hits, envValues); } catch { /* binary */ } }
}

const seen = new Set<string>(); const uniq = hits.filter((h) => { const k = `${h.rule}|${h.where}|${h.sample}`; return !seen.has(k) && seen.add(k); });
if (!uniq.length) { console.log(`clean: no secrets found (${args.join(' ') || 'working tree'})`); process.exit(0); }
console.error(`FOUND ${uniq.length} possible secret(s):`);
for (const h of uniq.slice(0, 200)) console.error(`  [${h.rule}] ${h.where}${h.line ? ':' + h.line : ''}  ${h.sample}`);
console.error('\nAny key that was ever committed or shipped must be treated as leaked: rotate it (docs/SECURITY.md), then purge history if needed.');
process.exit(1);
