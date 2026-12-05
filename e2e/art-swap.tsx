// Demonstrates adding art through the manifest with no code change (acceptance criterion 37):
// drops two test images into content/art/, rebuilds, serves the build on a second port and checks
// that the app shows them, with the documented fallbacks for what is still missing. Removes the
// test images and rebuilds again afterwards, whatever happens.
// Usage: npx tsx e2e/art-swap.tsx [screenshotDir]   (needs the local database from `npm run db`)
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import sharp from 'sharp';
import { chromium } from 'playwright-core';
import { CharacterFigure } from '../src/components/CharacterFigure';

const OUT = process.argv[2] ?? 'test-results/art-swap';
const PORT = 47801;
const BASE = `http://127.0.0.1:${PORT}`;
const PASS = 'a quiet harbor at seven';
const ART = join(process.cwd(), 'content/art');
const files = [join(ART, 'char-avery-s1-neutral.png'), join(ART, 'cw-priya-conversation.png')];
mkdirSync(OUT, { recursive: true });

let failures = 0;
const check = (name: string, ok: boolean, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
  if (!ok) failures++;
};

/** A transparent 1536 x 2048 portrait: the placeholder figure as a flat cut-out, filling about 85% of the height. */
async function fixture(path: string, id: string, color: string) {
  const inner = renderToStaticMarkup(<CharacterFigure characterId={id} accent={color} silhouette={color} />).replace('<svg ', '<svg width="1097" height="2048" x="219" y="-40" ');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1536" height="2048">${inner}</svg>`;
  await sharp(Buffer.from(svg)).png().toFile(path);
}

function run(cmd: string, args: string[]) {
  const r = spawnSync(cmd, args, { stdio: 'inherit' });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} failed`);
}

let server: ReturnType<typeof spawn> | null = null;
try {
  for (const f of files) if (existsSync(f)) throw new Error(`${f} already exists; this script only uses its own test files`);
  await fixture(files[0], 'avery', '#2BB3A8');
  await fixture(files[1], 'priya', '#2E8B57');
  run('npm', ['run', 'build', '--silent']);
  check('build accepts correctly named images', true);

  server = spawn('npx', ['tsx', 'server/local.ts'], { env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore' });
  for (let i = 0; i < 40; i++) {
    try {
      if ((await fetch(`${BASE}/api/auth/status`)).ok) break;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 250));
  }

  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const page = await (await browser.newContext({ viewport: { width: 1920, height: 1080 } })).newPage();
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(BASE);
  await page.getByTestId('passphrase').fill(PASS);
  await page.getByTestId('auth-submit').click();
  await page.getByTestId('facilitator-mode').waitFor();
  await page.evaluate(() => {
    localStorage.setItem('ssa-last-team', '1');
    sessionStorage.setItem('ssa-mode', 'facilitator');
  });
  await page.reload();
  await page.getByTestId('carousel').waitFor();
  await page.waitForTimeout(1200);

  const avery = page.getByTestId('carousel-item-1').locator('[data-art]');
  check('Avery on the ring uses the new image', (await avery.getAttribute('data-art')) === 'image:char-avery-s1-neutral.png');
  check('missing "pleased" falls back to neutral plus the sparkle effect', (await avery.getAttribute('data-effect')) === 'pleased');
  const loaded = await avery.locator('img').evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth === 600);
  check('processed WebP loads under the Content Security Policy', loaded);
  check('other characters keep their placeholders', (await page.getByTestId('carousel-item-2').locator('[data-art]').getAttribute('data-art')) === 'placeholder');
  await page.getByTestId('stage').screenshot({ path: `${OUT}/ring-with-test-art.png` });

  await page.getByTestId('nav-office').click();
  await page.getByTestId('office').waitFor();
  await page.waitForTimeout(900);
  check('office uses the new image for Avery', (await page.getByTestId('office-figure-team').locator('[data-art]').getAttribute('data-art')) === 'image:char-avery-s1-neutral.png');
  check('missing office pose falls back to the conversation pose', (await page.getByTestId('office-figure-priya').locator('[data-art]').getAttribute('data-art')) === 'image:cw-priya-conversation.png');
  check('coworkers without art stay silhouettes', (await page.getByTestId('office-figure-marcus').locator('[data-art]').getAttribute('data-art')) === 'silhouette');
  await page.getByTestId('stage').screenshot({ path: `${OUT}/office-with-test-art.png` });

  await page.getByTestId('nav-styleframe').click();
  await page.getByTestId('styleframe-3').click();
  await page.getByTestId('lesson-frame').waitFor();
  check('missing "thinking" falls back to neutral plus thought dots', (await page.getByTestId('lesson-frame').locator('[data-art]').first().getAttribute('data-effect')) === 'thinking');
  await page.waitForTimeout(700);
  await page.getByTestId('stage').screenshot({ path: `${OUT}/lesson-with-test-art.png` });
  check('no console errors', errors.length === 0, errors.join(' | '));
  await browser.close();
} finally {
  server?.kill();
  for (const f of files) rmSync(f, { force: true });
  run('npm', ['run', 'build', '--silent']); // restores the manifest and dist/ without the test images
  const leftovers = spawnSync('git', ['status', '--porcelain', 'content/art', 'shared/generated/art.ts'], { encoding: 'utf8' }).stdout.trim();
  check('test images removed and the manifest restored', leftovers === '' || leftovers === '?? content/art/', leftovers);
}
console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
