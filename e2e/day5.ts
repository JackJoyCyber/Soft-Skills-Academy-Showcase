// Browser walkthrough of the Day 5 build: the Data panel (closed during a session, an export offer
// when it ends), downloading all data, refusing a restore into a database with history and an edited
// file, then a full restore drill: a second server on an empty database (port 47802, ssa_restore),
// first-time setup, restore from the downloaded file with a table-by-table report, every team and
// history identical to the original, and a fresh export from the restored copy matching the file.
// Run after day4.ts on the same database, with `npm run local` running.
// Usage: npx tsx e2e/day5.ts [baseUrl] [screenshotDir]   (CHROME_PATH overrides the Chrome location)
import { chromium, type Page } from 'playwright-core';
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import pg from 'pg';
import { loadEnv } from '../scripts/env';
import { compareExports, verifyExport, type ExportFile } from '../server/backup-core';
import type { BackupStatus, TeamCard, TeamHistory } from '../shared/types';
import { holdTestId } from './hold';
import { closeAdmin, openAdmin } from './admin';

loadEnv();
const BASE = process.argv[2] ?? 'http://127.0.0.1:47800';
const OUT = process.argv[3] ?? 'test-results/day5';
const PASS = 'a quiet harbor at seven';
const RESTORE_PORT = 47802;
const RESTORE_BASE = `http://127.0.0.1:${RESTORE_PORT}`;
const RESTORE_DB = 'postgres://postgres@127.0.0.1:54329/ssa_restore';
const SETUP_CODE = process.env.SETUP_CODE ?? 'local-setup-code';
mkdirSync(OUT, { recursive: true });

let failures = 0;
function check(name: string, ok: boolean, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
  if (!ok) failures++;
}
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const consoleErrors: string[] = [];
const httpErrors: string[] = [];
async function newPage() {
  const page = await (await browser.newContext({ viewport: { width: 1920, height: 1080 }, acceptDownloads: true })).newPage();
  page.on('console', (m) => m.type() === 'error' && !m.text().startsWith('Failed to load resource') && consoleErrors.push(m.text()));
  page.on('pageerror', (e) => consoleErrors.push(e.message));
  page.on('response', (r) => r.status() >= 400 && httpErrors.push(`${r.request().method()} ${new URL(r.url()).host}${new URL(r.url()).pathname} ${r.status()}`));
  return page;
}
const page = await newPage();
const wait = (ms: number, p: Page = page) => p.waitForTimeout(ms);
async function holdOn(name: RegExp, p: Page = page) {
  const loc = p.getByRole('button', { name }).first();
  await loc.scrollIntoViewIfNeeded();
  const b = await loc.boundingBox();
  if (!b) throw new Error(`nothing to hold: ${name}`);
  await p.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await p.mouse.down();
  await wait(1000, p);
  await p.mouse.up();
  await wait(400, p);
}
const api = (p: Page, method: string, path: string) =>
  p.evaluate(
    async ([m, path]) => {
      const r = await fetch(path, { method: m, headers: { 'Content-Type': 'application/json' } });
      return { status: r.status, body: await r.json().catch(() => null) };
    },
    [method, path] as const,
  );
const message = async (p: Page = page) => {
  await p.getByTestId('data-message').waitFor();
  return (await p.getByTestId('data-message').innerText()).trim();
};
// Accessibility (acceptance 44): axe-core on the main screens; serious or critical findings fail.
const axeSource = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
async function axeScan(p: Page, where: string) {
  await wait(700, p);
  await p.evaluate(axeSource);
  const found = await p.evaluate(async () => {
    const r = await (window as unknown as { axe: { run: (d: Document, o: object) => Promise<{ violations: { id: string; impact: string; nodes: unknown[] }[] }> } }).axe.run(document, {
      resultTypes: ['violations'],
    });
    return r.violations.map((v) => ({ id: v.id, impact: v.impact, n: v.nodes.length }));
  });
  const bad = found.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  const minor = found.filter((v) => !bad.includes(v)).map((v) => `${v.id} ×${v.n}`);
  check(`accessibility scan: ${where} has no serious or critical findings`, bad.length === 0, bad.map((v) => `${v.impact} ${v.id} ×${v.n}`).join(', ') || (minor.length ? `minor: ${minor.join(', ')}` : 'clean'));
}
async function shotPanel(p: Page, name: string) {
  await p.getByTestId('data-panel').scrollIntoViewIfNeeded();
  await wait(300, p);
  await p.screenshot({ path: `${OUT}/${name}.png` });
}

// ---------- Sign in, Facilitator Mode ----------
await page.goto(BASE);
await page.getByTestId('auth-form').or(page.getByTestId('facilitator-mode')).or(page.getByTestId('presentation-mode')).first().waitFor();
if (await page.getByTestId('auth-form').count()) {
  await page.getByTestId('passphrase').fill(PASS);
  await page.getByTestId('auth-submit').click();
  await page.getByTestId('facilitator-mode').or(page.getByTestId('presentation-mode')).first().waitFor();
}
await page.evaluate(() => {
  sessionStorage.setItem('ssa-mode', 'facilitator');
  sessionStorage.setItem('ssa-screen', 'home');
  localStorage.setItem('ssa-last-team', '1');
});
await page.reload();
await page.getByTestId('facilitator-mode').waitFor();
await openAdmin(page, 'data');
check('the Data panel is in Admin', await page.getByTestId('data-panel').isVisible());
await axeScan(page, 'Admin, Data');
await closeAdmin(page);
await axeScan(page, 'Facilitator Mode home');
await page.getByTestId('nav-office').click();
await page.getByTestId('office').waitFor();
await axeScan(page, 'office');
await page.goto(`${BASE}/#/guide/1`);
await page.getByTestId('guide').waitFor();
await axeScan(page, 'Facilitator Guide');
await page.goto(BASE);
await page.evaluate(() => sessionStorage.setItem('ssa-screen', 'home'));
await page.reload();
await page.getByTestId('facilitator-mode').waitFor();
await openAdmin(page, 'data');
check('the nightly backup shows as not set up yet', (await page.getByTestId('last-nightly').innerText()).includes('not set up yet'));
await closeAdmin(page);

// ---------- Closed during a session; offered when it ends ----------
await page.getByRole('radiogroup', { name: 'Team for this session' }).getByText('Team Harbor').click();
await holdOn(/start session/i);
await page.getByTestId('running-session').waitFor();
await wait(600);
await openAdmin(page, 'data');
check('during a session the Data panel has no export or restore', (await page.getByTestId('data-locked').count()) === 1 && (await page.getByTestId('download-export').count()) === 0);
check('during a session the results by team stay closed too', (await page.getByTestId('team-results-locked').count()) === 1 && (await page.getByTestId('results-team-picker').count()) === 0);
check('the export is refused by the server during a session (S3)', (await api(page, 'GET', '/api/export')).status === 409);
await shotPanel(page, '01-data-during-session');
await closeAdmin(page);
await holdTestId(page, 'end-session');
await page.getByTestId('export-offer').waitFor();
check('ending the session offers an export', (await page.getByTestId('export-offer').innerText()).includes('Download a copy'));
await page.getByTestId('export-offer-open').click();
await page.getByTestId('download-export').waitFor();

// ---------- Download all data ----------
const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('download-export').click()]);
const exportPath = `${OUT}/${download.suggestedFilename()}`;
await download.saveAs(exportPath);
const file = verifyExport(JSON.parse(readFileSync(exportPath, 'utf8')));
const rows = Object.values(file.checksums).reduce((n, c) => n + c.rows, 0);
check('the download is a verified export with every table', /^ssa-export-\d{4}-\d{2}-\d{2}T\d{4}Z\.json$/.test(download.suggestedFilename()) && Object.keys(file.tables).length === 13, `${download.suggestedFilename()}, ${rows} rows`);
check('it holds the teams and their history', file.checksums.teams.rows === 5 && file.checksums.attempts.rows > 0 && file.checksums.progression_events.rows > 0, JSON.stringify(file.checksums.attempts));
check('it holds no sign-in data', !/passphrase|scrypt|auth_sessions|login_failures/.test(readFileSync(exportPath, 'utf8')));
check('the panel confirms the download and its fingerprint', (await message()).includes(file.sha256.slice(0, 12)));
check('the export offer goes away', (await page.getByTestId('export-offer').count()) === 0);
check('the last download is shown', !(await page.getByTestId('last-download').innerText()).includes('never'));
await shotPanel(page, '02-data-downloaded');

// ---------- Restores this database refuses ----------
await page.getByTestId('restore-file').setInputFiles(exportPath);
await page.getByRole('dialog').waitFor();
check('choosing a file shows what it holds before anything happens', (await page.getByRole('dialog').innerText()).includes(`${rows} rows`));
await page.screenshot({ path: `${OUT}/03-restore-confirm.png` });
await holdOn(/^Hold to restore \(press and hold\)$/);
check('a restore into a database with history is refused', (await message()).includes('already holds learning history'));
const tamperedPath = `${OUT}/tampered.json`;
const tampered = JSON.parse(readFileSync(exportPath, 'utf8')) as ExportFile;
(tampered.tables.progression_events[0] as { xp: number }).xp += 10;
writeFileSync(tamperedPath, JSON.stringify(tampered));
await page.getByTestId('restore-file').setInputFiles(tamperedPath);
await holdOn(/^Hold to restore \(press and hold\)$/);
check('an edited file is refused', (await message()).includes('changed or damaged'));
writeFileSync(`${OUT}/not-an-export.json`, '{"hello": "world"}');
await page.getByTestId('restore-file').setInputFiles(`${OUT}/not-an-export.json`);
check('a file that is not an export is refused in the browser', (await message()).includes('not a Soft Skills Academy export'));
const original1 = ((await api(page, 'GET', '/api/teams/1')).body as { team: TeamCard }).team;
const originalHistory1 = (await api(page, 'GET', '/api/teams/1/history')).body as TeamHistory;
const originalTeams = ((await api(page, 'GET', '/api/state')).body as { teams: TeamCard[] }).teams;

// ---------- Restore drill: a second server on an empty database ----------
const admin = new pg.Client({ connectionString: 'postgres://postgres@127.0.0.1:54329/postgres' });
await admin.connect();
await admin.query('drop database if exists ssa_restore');
await admin.query('create database ssa_restore');
await admin.end();
const server = spawn('npx', ['tsx', 'server/local.ts'], {
  env: { ...process.env, PORT: String(RESTORE_PORT), DATABASE_URL: RESTORE_DB, DATABASE_URL_UNPOOLED: RESTORE_DB },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let serverLog = '';
server.stdout.on('data', (d) => (serverLog += d));
server.stderr.on('data', (d) => (serverLog += d));
try {
  for (let i = 0; i < 60; i++) {
    const ok = await fetch(`${RESTORE_BASE}/api/health`).then((r) => r.ok).catch(() => false);
    if (ok) break;
    await new Promise((r) => setTimeout(r, 500));
  }
  const p2 = await newPage();
  await p2.goto(RESTORE_BASE);
  await p2.getByTestId('auth-form').waitFor();
  check('the empty restore database starts at first-time setup', await p2.getByText('First-time setup').isVisible());
  await p2.getByLabel('Setup code').fill(SETUP_CODE);
  await p2.getByLabel('New passphrase').fill(PASS);
  await p2.getByLabel('Confirm passphrase').fill(PASS);
  await p2.getByTestId('auth-submit').click();
  await p2.getByTestId('facilitator-mode').waitFor();
  await openAdmin(p2, 'data');
  await wait(600, p2);
  await p2.getByTestId('restore-file').setInputFiles(exportPath);
  await p2.getByRole('dialog').waitFor();
  await holdOn(/^Hold to restore \(press and hold\)$/, p2);
  const msg = await message(p2);
  check('the restore succeeds and reports every table matching', msg.includes(`Restored ${rows} rows`) && msg.includes('Every table matches'), msg);
  const reportRows = await p2.getByTestId('restore-report').locator('tr').allInnerTexts();
  check('the report lists all thirteen tables as matching', reportRows.length === 13 && reportRows.every((r) => r.includes('matches')), reportRows.join(' | '));
  await shotPanel(p2, '04-restored-report');
  check('the last restore is shown', (await p2.getByTestId('last-restore').count()) === 1);

  const restored1 = ((await api(p2, 'GET', '/api/teams/1')).body as { team: TeamCard }).team;
  const restoredHistory1 = (await api(p2, 'GET', '/api/teams/1/history')).body as TeamHistory;
  const restoredTeams = ((await api(p2, 'GET', '/api/state')).body as { teams: TeamCard[] }).teams;
  check("Team Harbor's card is identical after the restore", JSON.stringify(restored1) === JSON.stringify(original1), `XP ${restored1.progress?.xp} vs ${original1.progress?.xp}`);
  check("Team Harbor's history is identical after the restore", JSON.stringify(restoredHistory1) === JSON.stringify(originalHistory1));
  check('all five teams on the ring are identical', JSON.stringify(restoredTeams) === JSON.stringify(originalTeams));
  await closeAdmin(p2);
  await p2.getByTestId('nav-home').click();
  await wait(600, p2);
  await p2.screenshot({ path: `${OUT}/05-restored-ring.png` });
  await openAdmin(p2, 'data');

  const [dl2] = await Promise.all([p2.waitForEvent('download'), p2.getByTestId('download-export').click()]);
  const reexportPath = `${OUT}/reexport.json`;
  await dl2.saveAs(reexportPath);
  const reexport = verifyExport(JSON.parse(readFileSync(reexportPath, 'utf8')));
  const cmp = compareExports(file, reexport);
  check('an export of the restored copy matches the original file table by table', cmp.every((t) => t.match), cmp.filter((t) => !t.match).map((t) => t.table).join(', '));
  check('the same fingerprint', reexport.sha256 === file.sha256);

  await p2.getByTestId('restore-file').setInputFiles(exportPath);
  await holdOn(/^Hold to restore \(press and hold\)$/, p2);
  check('restoring a second time is refused (the copy now has history)', (await message(p2)).includes('already holds learning history'));
  const status = (await api(p2, 'GET', '/api/backups')).body as BackupStatus;
  check('the restored server records the restore and the download', status.lastRestore?.sha256 === file.sha256 && status.lastDownload?.sha256 === file.sha256);
} finally {
  server.kill();
}

// ---------- The stage at 960 × 540 (acceptance 28: legible when scaled down) ----------
await page.setViewportSize({ width: 960, height: 540 });
const showAt = async (screen: string) => {
  await page.evaluate((sc) => {
    sessionStorage.setItem('ssa-mode', 'presentation');
    sessionStorage.setItem('ssa-screen', sc);
  }, screen);
  await page.reload();
  await page.getByTestId('presentation-mode').waitFor();
  await wait(900);
};
await showAt('home');
await page.screenshot({ path: `${OUT}/06-ring-960x540.png` });
const stageBox = await page.getByTestId('stage').boundingBox();
check('the stage scales to fit 960 × 540 without cropping', !!stageBox && stageBox.width <= 960 && stageBox.height <= 540 && stageBox.width >= 940, JSON.stringify(stageBox));

check('no console errors', consoleErrors.length === 0, consoleErrors.join(' | '));
const expected = [/\/api\/export 409/, /\/api\/import 409/, /\/api\/import 400/, /47802\/api\/state 401/, /47802\/api\/auth\/status 401/];
const unexpected = httpErrors.filter((e) => !expected.some((re) => re.test(e)));
check('no unexpected HTTP errors', unexpected.length === 0, unexpected.join(' | '));
await browser.close();
console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
if (failures && serverLog) console.log(`\nRestore server log:\n${serverLog.slice(-2000)}`);
process.exit(failures ? 1 : 0);
