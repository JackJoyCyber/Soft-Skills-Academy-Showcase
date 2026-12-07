// Review screenshots of the office with the team heading to each destination in turn (Weeks 1–8),
// to check where people sit or stand and what they are doing there. The team's progress is changed in
// the browser only (the /api/state answer is edited on its way in), so any database will do.
// Usage: npx tsx e2e/office-review.ts [baseUrl=http://127.0.0.1:47800] [outDir=test-results/office] [stage=2]
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';

const BASE = process.argv[2] ?? 'http://127.0.0.1:47800';
const OUT = process.argv[3] ?? 'test-results/office';
const STAGE = Number(process.argv[4] ?? 2);
const SETUP_CODE = process.env.SETUP_CODE ?? 'local-setup-code';
const PASS = 'a quiet harbor at seven';
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: Number(process.env.SCALE ?? 1) });
let done: number[] = [];
await page.route('**/api/state', async (route) => {
  const res = await route.fetch();
  const body = await res.json();
  for (const t of body.teams ?? []) if (t.progress) Object.assign(t.progress, { completedWeeks: done, stage: STAGE, mess: 0 });
  await route.fulfill({ response: res, json: body });
});

await page.goto(BASE);
await page.getByTestId('auth-form').or(page.getByTestId('facilitator-mode')).first().waitFor();
if (await page.getByTestId('auth-form').count()) {
  if (await page.getByText('First-time setup').count()) {
    await page.getByLabel('Setup code').fill(SETUP_CODE);
    await page.getByLabel('New passphrase').fill(PASS);
    await page.getByLabel('Confirm passphrase').fill(PASS);
  } else await page.getByTestId('passphrase').fill(PASS);
  await page.getByTestId('auth-submit').click();
}
await page.getByTestId('facilitator-mode').waitFor();

for (let week = 1; week <= 9; week++) {
  done = Array.from({ length: week - 1 }, (_, i) => i + 1);
  await page.reload();
  await page.getByTestId('nav-office').click();
  await page.getByTestId('office').waitFor();
  await page.waitForTimeout(900);
  await page.getByTestId('office').screenshot({ path: `${OUT}/next-week-${week > 8 ? 'none' : week}.png` });
  console.log(`Saved ${OUT}/next-week-${week > 8 ? 'none' : week}.png`);
}
await browser.close();
