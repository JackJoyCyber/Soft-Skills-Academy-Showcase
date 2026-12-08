// Browser walkthrough of adding and removing teams: up to ten teams on the ring, each with its own
// look (the five extra looks included); a look another team has can't be chosen; a removed team goes
// under "Removed teams" (history kept) and can be brought back for 14 days, after which one with no
// history is gone (the clock is turned back in the database for that check); bringing a team back; no
// team changes during a session; accessibility scan; screenshots of the ring with six and ten teams.
// Run after day5.ts on the same database, with `npm run local` running.
// Usage: npx tsx e2e/day6.ts [baseUrl] [screenshotDir]   (CHROME_PATH overrides the Chrome location)
import { chromium } from 'playwright-core';
import pg from 'pg';
import { mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { AppState, TeamCard } from '../shared/types';
import { holdTestId } from './hold';
import { closeAdmin, openAdmin } from './admin';

const BASE = process.argv[2] ?? 'http://127.0.0.1:47800';
const OUT = process.argv[3] ?? 'test-results/day6';
const PASS = 'a quiet harbor at seven';
mkdirSync(OUT, { recursive: true });

let failures = 0;
function check(name: string, ok: boolean, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
  if (!ok) failures++;
}
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const page = await (await browser.newContext({ viewport: { width: 1920, height: 1080 } })).newPage();
const consoleErrors: string[] = [];
const httpErrors: string[] = [];
page.on('console', (m) => m.type() === 'error' && !m.text().startsWith('Failed to load resource') && consoleErrors.push(m.text()));
page.on('pageerror', (e) => consoleErrors.push(e.message));
page.on('response', (r) => r.status() >= 400 && httpErrors.push(`${r.request().method()} ${new URL(r.url()).pathname} ${r.status()}`));
const wait = (ms: number) => page.waitForTimeout(ms);
const getJson = <T>(path: string) => page.evaluate(async (p) => (await fetch(p)).json(), path) as Promise<T>;
const state = () => getJson<AppState>('/api/state');
const count = async () => (await page.getByTestId('team-count').innerText()).trim();
const frontId = async () => (await page.locator('[data-front="true"]').getAttribute('data-testid'))?.replace('carousel-item-', '');
const message = async () => (await page.getByTestId('teams-message').innerText()).trim();
const ringIds = async () => (await page.locator('[data-testid^="carousel-item-"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')!.replace('carousel-item-', '')))).sort((a, b) => +a - +b);

const axeSource = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
async function axeScan(where: string) {
  await wait(600);
  await page.evaluate(axeSource);
  const found = await page.evaluate(async () => {
    const r = await (window as unknown as { axe: { run: (d: Document, o: object) => Promise<{ violations: { id: string; impact: string; nodes: unknown[] }[] }> } }).axe.run(document, { resultTypes: ['violations'] });
    return r.violations.map((v) => ({ id: v.id, impact: v.impact, n: v.nodes.length }));
  });
  const bad = found.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  check(`accessibility scan: ${where} has no serious or critical findings`, bad.length === 0, bad.map((v) => `${v.impact} ${v.id} ×${v.n}`).join(', ') || 'clean');
}

async function addTeam(teamName: string, look: string, characterName = '') {
  await page.getByTestId('add-team').click();
  await page.getByTestId('add-team-form').waitFor();
  await page.getByTestId('new-team-name').fill(teamName);
  if (characterName) await page.getByTestId('new-character-name').fill(characterName);
  await page.getByTestId('new-team-look').locator(`[data-look="${look}"]`).click();
  await page.getByTestId('save-new-team').click();
  await page.getByTestId('add-team-form').waitFor({ state: 'detached' });
  await wait(900);
}
async function removeFront() {
  await holdTestId(page, 'remove-team');
  await page.getByTestId('teams-message').waitFor();
  await wait(900);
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
await openAdmin(page, 'teams');
await wait(800);
check('the Teams panel shows 5 of 10 teams', (await count()) === '5 of 10', await count());
const before = await state();
const harborXp = before.teams.find((t) => t.id === 1)!.progress!.xp;
check('Team Harbor has history from the earlier walkthroughs', harborXp > 0, `${harborXp} XP`);

// ---------- Add a team with one of the new looks ----------
await page.getByTestId('add-team').click();
await page.getByTestId('add-team-form').waitFor();
const takenLooks = await page.getByTestId('new-team-look').locator('button[disabled]').evaluateAll((els) => els.map((e) => e.getAttribute('data-look')));
check('the look picker shows the five looks in use as taken', JSON.stringify(takenLooks) === JSON.stringify(['avery', 'theo', 'sam', 'elena', 'kai']), takenLooks.join(','));
check('the look picker offers ten looks', (await page.getByTestId('new-team-look').locator('[data-look]').count()) === 10);
await axeScan('Admin with the add-team form open');
await page.getByRole('button', { name: 'Cancel' }).click();
await addTeam('Team Lantern', 'maya');
check('the new team is on the ring and in front', (await frontId()) === '6', await frontId());
check('the count reads 6 of 10', (await count()) === '6 of 10');
check('the ring shows the new character with the default name', (await page.getByTestId('carousel-item-6').innerText()).includes('Maya'));
check('the new look is drawn on the ring', (await page.getByTestId('carousel-item-6').locator('svg[data-figure="soft"]').count()) === 1);
check('the new team starts like every team (level 1, 0 XP)', JSON.stringify((await state()).teams.find((t) => t.id === 6)!.progress?.xp) === '0');
await closeAdmin(page);
await page.screenshot({ path: `${OUT}/01-ring-six-teams.png` });
await openAdmin(page, 'teams');

// ---------- Fill up to ten ----------
await addTeam('Team Orchard', 'jordan');
await addTeam('Team Meadow', 'noor');
await addTeam('Team Beacon', 'leo');
await addTeam('Team Atlas', 'ravi', 'Ravi');
check('ten teams on the ring', JSON.stringify(await ringIds()) === JSON.stringify(['1', '2', '3', '4', '5', '6', '7', '8', '9', '10']), (await ringIds()).join(','));
check('the count reads 10 of 10', (await count()) === '10 of 10');
check('adding an eleventh team is not offered', await page.getByTestId('add-team').isDisabled());
const looks = (await state()).teams.map((t) => t.characterId);
check('every team has its own look', new Set(looks).size === 10, looks.join(','));
// Turn the ring with the keyboard through all ten.
await closeAdmin(page);
await page.locator('body').click({ position: { x: 5, y: 5 } }).catch(() => undefined);
const seen = new Set<string>();
for (let i = 0; i < 10; i++) {
  await page.keyboard.press('ArrowRight');
  await wait(450);
  seen.add((await frontId()) ?? '');
}
check('the arrow keys visit all ten teams', seen.size === 10, [...seen].join(','));
await openAdmin(page, 'teams');
await page.getByTestId('team-row-1').click();
await wait(1000);
check('clicking a team in the panel brings it to the front', (await frontId()) === '1');
await page.evaluate(() => sessionStorage.setItem('ssa-mode', 'presentation'));
await page.reload();
await page.getByTestId('presentation-mode').waitFor();
await wait(1200);
await page.screenshot({ path: `${OUT}/02-ring-ten-teams-presentation.png` });
await page.evaluate(() => sessionStorage.setItem('ssa-mode', 'facilitator'));
await page.reload();
await page.getByTestId('facilitator-mode').waitFor();
await openAdmin(page, 'teams');
await wait(800);

// ---------- Removing a team with no history: kept 14 days to bring back ----------
await page.getByTestId('team-row-6').click();
await wait(900);
await page.getByTestId('remove-team').click();
await wait(300);
check('a click does not remove a team', (await count()) === '10 of 10');
await removeFront();
check('a team with no history is removed', (await count()) === '9 of 10' && !(await ringIds()).includes('6'));
check(
  '…and listed under Removed teams, to bring back for 14 days',
  (await page.getByTestId('restore-team-6').count()) === 1 && /can come back until \w+ \d+/.test(await page.getByTestId('removed-when-6').innerText()) && (await message()).includes('for 14 days'),
  await message(),
);
check('the ring moves to another team', (await frontId()) !== '6');

// ---------- Change a look in Team details (Maya's look is free again) ----------
await page.getByTestId('team-row-9').click();
await wait(900);
const editLook = page.getByTestId('identity-editor').getByTestId('edit-look');
check('Team details shows the look picker with taken looks disabled', (await editLook.locator('button[disabled]').count()) === 8);
await editLook.locator('[data-look="maya"]').click();
await page.getByTestId('save-identity').click();
await wait(800);
check('Team Beacon now has the Maya look', (await state()).teams.find((t) => t.id === 9)!.characterId === 'maya');

// ---------- Removing: history → kept, can be brought back ----------
await page.getByTestId('team-row-1').click();
await wait(900);
await removeFront();
check('Team Harbor is off the ring', !(await ringIds()).includes('1'));
check('Team Harbor is listed under Removed teams', (await page.getByTestId('archived-teams').innerText()).includes('Team Harbor'));
check('the message says it can be brought back', (await message()).includes('brought back from Removed teams'), await message());
check('Team Harbor is not offered for a session', !(await page.getByRole('radiogroup', { name: 'Team for this session' }).innerText()).includes('Team Harbor'));
await page.screenshot({ path: `${OUT}/03-removed-teams.png` });
await page.getByTestId('teams-panel').screenshot({ path: `${OUT}/04-teams-panel.png` });

// Fill the ring again: bringing back is refused while ten teams are active.
await addTeam('Team Harborview', 'avery', 'Ari');
await addTeam('Team Summit Two', 'leo', 'Lee');
check('ten teams again', (await count()) === '10 of 10');
check('"Bring back" is off while ten teams are on the ring', await page.getByTestId('restore-team-1').isDisabled());
await page.getByTestId(`team-row-${(await state()).teams.find((t) => t.teamName === 'Team Harborview')!.id}`).click();
await wait(900);
await removeFront();
await page.getByTestId('restore-team-1').click();
await wait(1000);
const back = (await state()).teams.find((t) => t.id === 1);
check('Team Harbor is back on the ring with its look', back?.characterId === 'avery' && (await ringIds()).includes('1'));
check('…and its history is intact', back?.progress?.xp === harborXp, `${back?.progress?.xp} XP`);
check('Team Harbor is no longer under Removed teams', (await page.getByTestId('restore-team-1').count()) === 0 && (await page.getByTestId('removed-when-1').count()) === 0 && !(await state()).archivedTeams.some((t) => t.id === 1));
check('the ring brings the returning team to the front', (await frontId()) === '1');
// 14 days on, a removed team with no history is gone (turn its clock back in the database).
const db = new pg.Client({ connectionString: process.env.WALK_DB ?? 'postgres://postgres@127.0.0.1:54329/ssa_dev' });
await db.connect();
await db.query(`update teams set archived_at = now() - interval '15 days' where id = 6`);
await db.end();
await page.reload();
await page.getByTestId('facilitator-mode').waitFor();
await openAdmin(page, 'teams');
await wait(600);
check('after 14 days a removed team with no history is gone', (await page.getByTestId('restore-team-6').count()) === 0 && !(await state()).archivedTeams.some((t) => t.id === 6));

// ---------- No team changes during a session ----------
await closeAdmin(page);
await page.getByRole('radiogroup', { name: 'Team for this session' }).getByText('Team Orchard').click();
await holdTestId(page, 'start-session');
await page.getByTestId('running-session').waitFor();
await wait(900);
check('a session can start for an added team', (await state()).session?.teamId === 7);
await openAdmin(page, 'teams');
check('during a session the Teams panel offers no add or remove', (await page.getByTestId('add-team').count()) === 0 && (await page.getByTestId('remove-team').count()) === 0);
await closeAdmin(page);
check('the ring is on the session team', (await frontId()) === '7');
const others = (await state()).teams.filter((t: TeamCard) => t.id !== 7);
check('other teams carry identity only during the session', others.every((t) => t.progress === null));
await holdTestId(page, 'end-session');
await page.getByTestId('running-session').waitFor({ state: 'detached' });
await wait(600);
await openAdmin(page, 'teams');
check('after the session the Teams panel is back', (await page.getByTestId('add-team').count()) === 1);
await closeAdmin(page);
await axeScan('Facilitator Mode home with ten teams');

check('no console errors', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '));
check('no failed requests', httpErrors.length === 0, httpErrors.slice(0, 5).join(', '));
await browser.close();
console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
