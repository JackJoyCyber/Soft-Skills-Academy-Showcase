// Build check (acceptance 2): the built site in dist/ must hold no connection string, database
// password, private key, token or the value of any secret environment variable. Runs after every
// build (locally and on Vercel); a hit fails the build.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = process.argv[2] ?? 'dist';
const patterns: [string, RegExp][] = [
  ['Postgres connection string', /postgres(?:ql)?:\/\/[^\s"'`]*@/i],
  ['Neon password', /\bnpg_[A-Za-z0-9]{8,}/],
  ['private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['GitHub token', /\b(?:ghp|gho|ghs|ghu)_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{20,}/],
  ['Vercel token', /\bvercel_[A-Za-z0-9]{20,}/i],
  ['server-only code', /scrypt|SESSION_SECRET|SETUP_CODE|DATABASE_URL/],
];
// The values of these, whenever set while building (Vercel sets them), must not be in the bundle.
const secretNames = ['DATABASE_URL', 'DATABASE_URL_UNPOOLED', 'SESSION_SECRET', 'SETUP_CODE', 'PGPASSWORD', 'POSTGRES_PASSWORD', 'SOURCE_DATABASE_URL'];
const secretValues = secretNames.map((n) => [n, process.env[n]] as const).filter((x): x is readonly [string, string] => !!x[1] && x[1].length >= 8);

function* files(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* files(p);
    else if (/\.(js|mjs|css|html|json|map|txt|svg)$/.test(name)) yield p;
  }
}

const problems: string[] = [];
let scanned = 0;
for (const f of files(root)) {
  const text = readFileSync(f, 'utf8');
  scanned++;
  for (const [what, re] of patterns) if (re.test(text)) problems.push(`${relative('.', f)}: looks like it contains a ${what}`);
  for (const [name, value] of secretValues) if (text.includes(value)) problems.push(`${relative('.', f)}: contains the value of ${name}`);
}
if (problems.length) {
  console.error(`Secret scan failed:\n  ${problems.join('\n  ')}`);
  process.exit(1);
}
console.log(`Secret scan: ${scanned} built files checked, nothing found${secretValues.length ? ` (including the values of ${secretValues.map(([n]) => n).join(', ')})` : ''}.`);
