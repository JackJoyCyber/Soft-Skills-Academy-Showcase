// Local runner: serves the built app and the same API on one computer.
// Used for development, tests, and as the emergency runner if Vercel is unavailable.
//   npm run build && npm run local
import { createServer } from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { extname, join, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnv, migrationUrl } from '../scripts/env.js';
import { migrate } from '../scripts/migrate.js';
import { handleNode } from './http.js';
import { dispatch } from './router.js';

loadEnv();

// SSA_DIST serves another build (e2e/rehearse.ts runs a production and a rehearsal build side by side).
const root = process.env.SSA_DIST ?? join(dirname(fileURLToPath(import.meta.url)), '../dist');
const port = Number(process.env.PORT ?? 47800);
const host = process.env.HOST ?? '127.0.0.1';

const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.json': 'application/json',
};

function securityHeaders(res: import('node:http').ServerResponse) {
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'",
  );
}

async function main() {
  const direct = migrationUrl();
  if (direct) await migrate(direct, () => undefined);
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    securityHeaders(res);
    if (url.pathname.startsWith('/api/')) {
      void handleNode(req, res, dispatch);
      return;
    }
    let file = normalize(join(root, decodeURIComponent(url.pathname)));
    if (!file.startsWith(root) || !existsSync(file) || statSync(file).isDirectory()) file = join(root, 'index.html');
    if (!existsSync(file)) {
      res.statusCode = 503;
      res.end('Run "npm run build" first.');
      return;
    }
    res.setHeader('Content-Type', types[extname(file)] ?? 'application/octet-stream');
    if (file.includes(`${join(root, 'assets')}`)) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    createReadStream(file).pipe(res);
  });
  server.listen(port, host, () => console.log(`Soft Skills Academy running at http://${host}:${port}`));
}

void main();
