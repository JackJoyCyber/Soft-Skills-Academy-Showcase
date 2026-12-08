// Browser walkthrough of finishing a group of teams: the final results as a printable report and a
// spreadsheet table (checked inside the downloaded files), starting one team over (the earlier run
// kept under Removed teams with its date), the reset that stays closed until a full download taken
// after the last change, the reset dialog (Cancel first, keep the teams or the five starting teams),
// the app empty afterwards and ready for the next group; accessibility scans; screenshots of the
// panel, the dialog and the report.
// Run after day6.ts on the same database, with `npm run local` running.
// Usage: npx tsx e2e/day7.ts [baseUrl] [screenshotDir]   (CHROME_PATH overrides the Chrome location)
import { chromium, type Page } from 'playwright-core';
import { mkdirSync, readFileSync } from 'node:fs';
import pg from 'pg';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import type { AppState, BackupStatus } from '../shared/types';
import { holdTestId } from './hold';
import { closeAdmin, openAdmin } from './admin';

const BASE = process.argv[2] ?? 'http://127.0.0.1:47800';
const OUT = process.argv[3] ?? 'test-results/day7';
const PASS = 'a quiet harbor at seven';
mkdirSync(OUT, { recursive: true });

let failures = 0;
function check(name: string, ok: boolean, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
  if (!ok) failures++;
}
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
const page = await context.newPage();
const consoleErrors: string[] = [];
const httpErrors: string[] = [];
page.on('console', (m) => m.type() === 'error' && !m.text().startsWith('Failed to load resource') && consoleErrors.push(m.text()));
page.on('pageerror', (e) => consoleErrors.push(e.message));
page.on('response', (r) => r.status() >= 400 && httpErrors.push(`${r.request().method()} ${new URL(r.url()).pathname} ${r.status()}`));
const wait = (ms: number, p: Page = page) => p.waitForTimeout(ms);
const getJson = <T>(path: string) => page.evaluate(async (p) => (await fetch(p)).json(), path) as Promise<T>;
const state = () => getJson<AppState>('/api/state');
const backups = () => getJson<BackupStatus>('/api/backups');
const dataMessage = async () => {
  await page.getByTestId('data-message').waitFor();
  return (await page.getByTestId('data-message').innerText()).trim();
};

const axeSource = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
async function axeScan(p: Page, where: string) {
  await wait(600, p);
  await p.evaluate(axeSource);
  const found = await p.evaluate(async () => {
    const r = await (window as unknown as { axe: { run: (d: Document, o: object) => Promise<{ violations: { id: string; impact: string; nodes: unknown[] }[] }> } }).axe.run(document, { resultTypes: ['violations'] });
    return r.violations.map((v) => ({ id: v.id, impact: v.impact, n: v.nodes.length }));
  });
  const bad = found.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  check(`accessibility scan: ${where} has no serious or critical findings`, bad.length === 0, bad.map((v) => `${v.impact} ${v.id} ×${v.n}`).join(', ') || 'clean');
}
async function downloadBy(testId: string) {
  const [d] = await Promise.all([page.waitForEvent('download'), page.getByTestId(testId).click()]);
  const path = `${OUT}/${d.suggestedFilename()}`;
  await d.saveAs(path);
  return { name: d.suggestedFilename(), path, text: readFileSync(path, 'utf8') };
}
async function shotFinish(name: string) {
  await page.getByTestId('finish-group').scrollIntoViewIfNeeded();
  await wait(300);
  await page.getByTestId('data-panel').screenshot({ path: `${OUT}/${name}.png` });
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
await page.getByTestId('finish-group').waitFor();

const before = await state();
const harbor = before.teams.find((t) => t.id === 1)!;
check('the group from the earlier walkthroughs is there', before.teams.length === 10 && (harbor.progress?.xp ?? 0) > 0, `${before.teams.length} teams, Team Harbor ${harbor.progress?.xp} XP`);
check('the reset is closed: the last download is older than the last change', (await page.getByTestId('reset-open').isDisabled()) && (await page.getByTestId('reset-backup-state').innerText()).includes('Needed'));
await shotFinish('01-finish-group');

// ---------- Final results: report and table ----------
const report = await downloadBy('results-html');
check('the results report downloads as a dated HTML file', /^ssa-results-\d{4}-\d{2}-\d{2}\.html$/.test(report.name), report.name);
check('…with the title, the period and a summary row per team', report.text.includes('<h1>Soft Skills Academy: final results</h1>') && before.teams.every((t) => report.text.includes(t.teamName)));
check('…and Team Harbor’s lessons with their titles and choices', report.text.includes('The Saturday Scramble') && report.text.includes('The Rainy Saturday'));
check('…with no scripts and nothing personal beyond team and character names', !/<script/i.test(report.text) && !/@[a-z0-9-]+\.[a-z]/i.test(report.text));
check('the panel confirms the report', (await dataMessage()).includes(report.name));
const csv = await downloadBy('results-csv');
const csvLines = csv.text.split('\r\n').filter(Boolean);
check('the results table downloads as CSV with one row per team', /^ssa-results-\d{4}-\d{2}-\d{2}\.csv$/.test(csv.name) && csvLines.length === 1 + before.teams.length + before.archivedTeams.filter((t) => t.hasHistory).length, `${csvLines.length - 1} rows`);
check('…with level, XP, stage, abilities and the seven traits as columns', /^Team,Character,Status,Level,XP,Stage,.*Abilities.*Empathy/.test(csvLines[0]));
check('…and Team Harbor’s XP as on the team card', csvLines.some((l) => l.startsWith(`Team Harbor,Avery,Active,`) && l.split(',')[4] === String(harbor.progress!.xp)));

// The report on its own, as the facilitator would open it.
const reportPage = await context.newPage();
await reportPage.goto(pathToFileURL(report.path).href);
await reportPage.waitForLoadState('load');
check('the report opens on its own in a browser', (await reportPage.locator('h1').innerText()).includes('final results'));
await reportPage.setViewportSize({ width: 1100, height: 1400 });
await reportPage.screenshot({ path: `${OUT}/02-results-report.png`, fullPage: true });
await axeScan(reportPage, 'results report');
await reportPage.emulateMedia({ media: 'print' });
await reportPage.pdf?.({ path: `${OUT}/02-results-report.pdf`, format: 'A4' }).catch(() => undefined);
await reportPage.close();

// ---------- Results by team: picker, on-screen results, the team's own downloads ----------
const picker = page.getByTestId('results-team-picker');
await picker.waitFor();
check('the Data tab lists every team, removed ones with history too, in a team picker', (await page.getByTestId('results-team').count()) === before.teams.length + before.archivedTeams.filter((t) => t.hasHistory).length);
await page.getByTestId('results-team-picker').getByRole('radio', { name: 'Team Harbor', exact: true }).click();
const detail = page.getByTestId('team-results-detail');
await detail.waitFor();
const harborSummary = await page.getByTestId('team-results-summary').innerText();
check('picking a team shows its level, XP and stage on screen', harborSummary.includes(`Level ${harbor.progress!.level}`) && harborSummary.includes(`${harbor.progress!.xp} XP`) && harborSummary.includes(harbor.progress!.stageName), harborSummary);
check('…its abilities and each lesson with its decisions against the strongest move', (await page.getByTestId('team-results-abilities').innerText()).includes('Timekeeper') && (await page.getByTestId('team-results-lessons').innerText()).includes('The Saturday Scramble') && (await page.getByTestId('team-results-lessons').innerText()).includes('Strongest'));
check('the results on screen are read-only (no void or correction controls)', (await detail.locator('button').count()) === 0 && (await detail.locator('input, textarea').count()) === 0);
await page.getByTestId('team-results').screenshot({ path: `${OUT}/02b-results-by-team.png` });
const teamReport = await downloadBy('team-results-html');
check('the team report downloads with the team in its name and only that team inside', /^ssa-results-team-harbor-\d{4}-\d{2}-\d{2}\.html$/.test(teamReport.name) && teamReport.text.includes('<h1>Soft Skills Academy: results for Team Harbor</h1>') && !before.teams.filter((t) => t.id !== 1).some((t) => teamReport.text.includes(`>${t.teamName}<`)), teamReport.name);
const teamCsv = await downloadBy('team-results-csv');
const teamCsvLines = teamCsv.text.split('\r\n').filter(Boolean);
check('the team table has the header and one row for that team', teamCsvLines.length === 2 && teamCsvLines[1].startsWith('Team Harbor,'), `${teamCsvLines.length} lines`);
const other = before.teams.find((t) => t.id !== 1)!;
await page.getByTestId('results-team-picker').getByRole('radio', { name: other.teamName, exact: true }).click();
await page.locator(`[data-testid="team-results-detail"][data-team="${other.id}"]`).waitFor();
check('picking another team switches the results on screen', (await page.getByTestId('team-results-name').innerText()).includes(other.teamName));
await axeScan(page, 'Data tab with results by team');

// ---------- Start one team over ----------
await openAdmin(page, 'teams');
await page.getByTestId('team-row-1').click();
await wait(900);
check('a team with progress offers "Start over"', (await page.getByTestId('restart-team').count()) === 1);
await holdTestId(page, 'restart-team');
await page.getByTestId('teams-message').waitFor();
await wait(900);
const afterRestart = await state();
const fresh = afterRestart.teams.find((t) => t.teamName === 'Team Harbor');
check('a fresh Team Harbor with the same look is on the ring', !!fresh && fresh.id !== 1 && fresh.characterId === 'avery' && fresh.progress?.xp === 0, `id ${fresh?.id}`);
check('the ring still holds ten teams', afterRestart.teams.length === 10);
check('the earlier run is under Removed teams with the date', afterRestart.archivedTeams.some((t) => t.id === 1 && t.archivedAt) && /removed \w+/.test(await page.getByTestId('archived-teams').innerText()));
check('the fresh team is at the front and offers no "Start over"', (await page.locator('[data-front="true"]').getAttribute('data-testid')) === `carousel-item-${fresh?.id}` && (await page.getByTestId('restart-team').count()) === 0);
await page.getByTestId('teams-panel').screenshot({ path: `${OUT}/03-started-over.png` });
check('the earlier run can be brought back for 14 days', (await page.getByTestId('restore-team-1').count()) === 1 && (await page.getByTestId('removed-when-1').innerText()).includes('can come back until'));
// 14 days on (the clock turned back in the database): it stays listed with its results, without Bring back.
const db = new pg.Client({ connectionString: process.env.WALK_DB ?? 'postgres://postgres@127.0.0.1:54329/ssa_dev' });
await db.connect();
await db.query(`update teams set archived_at = now() - interval '20 days' where id = 1`);
await db.end();
await page.reload();
await page.getByTestId('facilitator-mode').waitFor();
await openAdmin(page, 'teams');
await wait(600);
check(
  'after 14 days a removed team with history stays listed, results kept, without Bring back',
  (await page.getByTestId('restore-team-1').count()) === 0 && (await page.getByTestId('removed-when-1').innerText()).includes('results kept') && (await getJson<{ teams: { id: number }[] }>('/api/results')).teams.some((t) => t.id === 1),
);

// ---------- The reset waits for a full download ----------
await openAdmin(page, 'data');
check('starting over is a change, so the reset stays closed', await page.getByTestId('reset-open').isDisabled());
const exported = await downloadBy('download-export');
await wait(600);
check('after "Download all data" the reset opens', !(await page.getByTestId('reset-open').isDisabled()) && (await page.getByTestId('reset-backup-state').innerText()).includes('Done'), exported.name);

await page.getByTestId('reset-open').click();
await page.getByRole('dialog').waitFor();
check('the reset dialog starts on Cancel', await page.getByTestId('reset-cancel').evaluate((el) => el === document.activeElement));
check('…and keeps the current teams unless told otherwise', await page.getByTestId('reset-keep').isChecked());
await page.getByRole('dialog').screenshot({ path: `${OUT}/04-reset-dialog.png` });
await axeScan(page, 'reset dialog');
await page.getByTestId('reset-confirm').click();
await wait(400);
check('a click on "Hold to reset" does nothing', (await page.getByRole('dialog').count()) === 1 && (await state()).archivedTeams.length > 0);
await page.getByTestId('reset-cancel').click();
await page.getByRole('dialog').waitFor({ state: 'detached' });
check('Cancel changes nothing', (await state()).archivedTeams.length === afterRestart.archivedTeams.length);

// Reset, keeping the teams.
await page.getByTestId('reset-open').click();
await page.getByRole('dialog').waitFor();
await holdTestId(page, 'reset-confirm');
await page.getByRole('dialog').waitFor({ state: 'detached' });
const keptMsg = await dataMessage();
check('the panel reports the reset', /Reset done: \d+ history rows cleared/.test(keptMsg), keptMsg.slice(0, 60));
const kept = await state();
check('the same ten teams stay with their names and looks', kept.teams.length === 10 && kept.teams.every((t) => afterRestart.teams.some((a) => a.id === t.id && a.teamName === t.teamName && a.characterId === t.characterId)));
check('every team is back to zero', kept.teams.every((t) => t.progress?.xp === 0 && t.progress.lessonsCompleted === 0 && t.progress.abilities.length === 0 && t.progress.awaitingApproval.length === 0));
await openAdmin(page, 'teams');
check('removed teams are gone', kept.archivedTeams.length === 0 && (await page.getByTestId('archived-teams').count()) === 0);
check('no team offers "Start over"', (await page.getByTestId('teams-panel').count()) === 1 && (await page.getByTestId('restart-team').count()) === 0);
await openAdmin(page, 'data');
const st = await backups();
check('the data record notes the reset with the fingerprint of the download', st.lastReset?.sha256 === JSON.parse(exported.text).sha256 && (await page.getByTestId('last-reset').count()) === 1);
check('with nothing saved the reset needs no new download', st.resetReady && st.lastChangeAt === null);
await page.reload();
await page.getByTestId('facilitator-mode').waitFor();
await openAdmin(page, 'teams');
await page.getByTestId('teams-panel').waitFor();
check('a refresh shows the empty app too', (await page.getByTestId('archived-teams').count()) === 0);
await openAdmin(page, 'data');
await shotFinish('05-after-reset');

// ---------- The next group starts normally ----------
await closeAdmin(page);
await page.getByRole('radiogroup', { name: 'Team for this session' }).getByText('Team Orchard').click();
await holdTestId(page, 'start-session');
await page.getByTestId('running-session').waitFor();
check('a session starts for the next group', (await state()).session?.teamId === 7);
await openAdmin(page, 'data');
check('during a session the results and the reset are hidden', (await page.getByTestId('data-panel').count()) === 1 && (await page.getByTestId('finish-group').count()) === 0);
await closeAdmin(page);
await holdTestId(page, 'end-session');
await page.getByTestId('running-session').waitFor({ state: 'detached' });
await openAdmin(page, 'data');
await page.getByTestId('finish-group').waitFor();
await wait(600);
check('the session is a change, so the reset is closed again', await page.getByTestId('reset-open').isDisabled());

// ---------- Reset back to the five starting teams ----------
await downloadBy('download-export');
await wait(600);
await page.getByTestId('reset-open').click();
await page.getByRole('dialog').waitFor();
await page.getByTestId('reset-defaults').check();
await holdTestId(page, 'reset-confirm');
await page.getByRole('dialog').waitFor({ state: 'detached' });
await dataMessage();
await wait(900);
const defaults = await state();
check('the five starting teams are back', defaults.teams.map((t) => `${t.id} ${t.teamName}`).join(', ') === '1 Team Harbor, 2 Team Summit, 3 Team Ember, 4 Team Grove, 5 Team Comet');
await closeAdmin(page);
check('the ring shows five teams', (await page.locator('[data-testid^="carousel-item-"]').count()) === 5);
await axeScan(page, 'Facilitator Mode home after the reset');

check('no console errors', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '));
check('no failed requests', httpErrors.length === 0, httpErrors.slice(0, 5).join(', '));
await browser.close();
console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
