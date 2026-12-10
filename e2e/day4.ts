// Browser walkthrough of the Day 4 build (no approval step since 2026-12-08): Week 1 counted at once,
// level, ability and team card, the history table, voiding a decision of a completed lesson, Week 2
// played with a mid-lesson void and completed (new stage: Developing), a discussion bonus added after
// completing (reason kept private), a replay as practice with only a replay bonus, abandoning a lesson,
// opening a week early, and session separation for the history. Every summary is scanned for private
// reasons. Needs a running server and the database left by day1.ts, day2.ts and day3.ts (Team Harbor
// has completed Week 1; no session running).
// Usage: npx tsx e2e/day4.ts [baseUrl] [screenshotDir]   (CHROME_PATH overrides the Chrome location)
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import type { Lesson } from '../shared/schema';
import { paletteHex, WEEKS } from '../src/lib/content';

const lessonAbilities = WEEKS.map((w) => w.ability);
import type { TeamCard, TeamHistory } from '../shared/types';
import { holdTestId } from './hold';

const BASE = process.argv[2] ?? 'http://127.0.0.1:47800';
const OUT = process.argv[3] ?? 'test-results/day4';
const PASS = 'a quiet harbor at seven';
mkdirSync(OUT, { recursive: true });

let failures = 0;
function check(name: string, ok: boolean, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
  if (!ok) failures++;
}
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const consoleErrors: string[] = [];
const httpErrors: string[] = [];
const page = await (await browser.newContext({ viewport: { width: 1920, height: 1080 } })).newPage();
page.on('console', (m) => m.type() === 'error' && !m.text().startsWith('Failed to load resource') && consoleErrors.push(m.text()));
page.on('pageerror', (e) => consoleErrors.push(e.message));
page.on('response', (r) => r.status() >= 400 && httpErrors.push(`${r.request().method()} ${new URL(r.url()).pathname} ${r.status()}`));

const wait = (ms: number) => page.waitForTimeout(ms);
async function press(key: string) {
  await page.keyboard.press(key);
  await wait(250);
}
async function holdKey(key: string) {
  await page.keyboard.down(key);
  await wait(1000);
  await page.keyboard.up(key);
  await wait(300);
}
async function holdOn(testIdOrName: string | RegExp) {
  const loc = typeof testIdOrName === 'string' ? page.getByTestId(testIdOrName) : page.getByRole('button', { name: testIdOrName }).first();
  await loc.scrollIntoViewIfNeeded();
  const b = await loc.boundingBox();
  if (!b) throw new Error(`nothing to hold: ${testIdOrName}`);
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await wait(1000);
  await page.mouse.up();
  await wait(300);
}
const step = () => page.getByTestId('lesson').getAttribute('data-step');
const api = (method: string, path: string, body?: unknown) =>
  page.evaluate(
    async ([m, p, b]) => {
      const r = await fetch(p as string, { method: m as string, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined });
      return { status: r.status, body: await r.json().catch(() => null) };
    },
    [method, path, body] as const,
  );
const teamCard = async (id: number) => ((await api('GET', `/api/teams/${id}`)).body as { team: TeamCard }).team;
const history = async (id: number) => (await api('GET', `/api/teams/${id}/history`)).body as TeamHistory;
const stageText = async () => (await page.getByTestId('stage').innerText()).replace(/[“”]/g, '"').replace(/[‘’]/g, "'");
const leaks: string[] = [];
async function scanStage(where: string, secrets: string[]) {
  const text = await stageText();
  for (const s of secrets) if (text.includes(s)) leaks.push(`${where}: ${s}`);
}
async function presentation() {
  await page.getByTestId('go-presentation').click();
  await page.getByTestId('presentation-mode').waitFor();
  await wait(400);
}
async function facilitator() {
  await page.keyboard.press('Control+Shift+F');
  await page.getByTestId('go-facilitator').click();
  await page.getByTestId('facilitator-mode').waitFor();
  await wait(400);
}
async function startSession(teamName: string) {
  await page.getByTestId('nav-home').click();
  await page.getByRole('radiogroup', { name: 'Team for this session' }).getByText(teamName).click();
  await holdOn(/start session/i);
  await page.getByTestId('running-session').waitFor();
  await wait(800);
}
async function endSession() {
  await holdTestId(page, 'end-session');
  await page.getByRole('radiogroup', { name: 'Team for this session' }).waitFor();
  await wait(500);
}
async function openWeek(n: number) {
  await page.getByTestId('nav-office').click();
  await page.getByTestId('office').waitFor();
  await press(String(n));
  await page.getByTestId('destination-card').waitFor();
  await wait(700);
}
/** Plays the current decision: select, hold to lock, wait out the undo, reveal, debrief, next. */
async function playDecision(choice: number) {
  await press(String(choice));
  await holdKey('Enter');
  await wait(5500);
  await holdKey('r');
  await press('n'); // debrief
  await press('n'); // next decision (or the Wrap)
}
/** From the title screen through the Hook, Teach slides and Model to Decision 1. */
async function toDecisions() {
  for (let i = 0; i < 10 && (await step()) !== 'd1:present'; i++) await press('n');
}
async function fillReason(text: string) {
  await page.getByTestId('reason-input').click();
  await page.keyboard.type(text); // key by key: the field must keep the focus while typing
  await page.getByTestId('reason-confirm').click();
  await page.getByTestId('reason-input').waitFor({ state: 'detached' });
  await wait(600);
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
if (await page.getByTestId('running-session').count()) await endSession();

const week2 = ((await api('GET', '/api/lessons/2')).body as { lesson: Lesson }).lesson;
check('Week 2 is served and published', week2.title === 'The Rainy Saturday' && week2.status === 'published');
// Academy Stage 3: the outfit stage follows all of a team's courses. These checks are about Soft Skills alone, so
// Team Harbor plays them in a department whose school has no courses (the stage follows the eight lessons, as
// before the Academy); at the end it moves back to Event Services and keeps the stage it reached.
const identityOf = (t: TeamCard) => ({ teamName: t.teamName, characterName: t.characterName, pronouns: t.pronouns, paletteKey: t.paletteKey });
await api('POST', '/api/departments', { name: 'Events' });
const moved = await api('PUT', '/api/teams/1/identity', { ...identityOf(await teamCard(1)), departmentId: 'events' });
check('Team Harbor moves to a department with no courses yet (Soft Skills is its only course)', moved.status === 200 && (await teamCard(1)).progress!.overall?.total === 8, JSON.stringify((await teamCard(1)).progress!.overall));
const before = await teamCard(1);
check('Week 1 counted as soon as day3 completed it: nothing waits for approval', before.progress!.xp === 140 && before.progress!.awaitingApproval.length === 0 && before.progress!.abilities.join() === 'Timekeeper', JSON.stringify(before.progress));

// ---------- No approval step: the next week is open at once ----------
await startSession('Team Harbor');
check('starting the session shows no approval reminder', (await page.getByTestId('approval-reminder').count()) === 0 && (await page.getByTestId('awaiting-approval-note').count()) === 0);
await openWeek(2);
check('the Week 1 emblem already stands in the office', (await page.getByTestId('office-emblems').getAttribute('data-count')) === '1');
check('Week 2 can start straight away', (await page.getByTestId('hotspot-2').getAttribute('data-status')) === 'next' && (await page.getByTestId('start-lesson').count()) === 1 && (await page.getByTestId('awaiting-approval').count()) === 0);
const afterW1 = before;
// ---------- Team card and history ----------
await page.getByTestId('nav-home').click();
await page.getByTestId('team-details').waitFor();
await wait(600);
check('the team card shows the level and the earned ability', (await page.getByTestId('team-details').innerText()).includes(`Level ${afterW1.progress!.level}`) && (await page.getByTestId('ability-slots').innerText()).includes('Timekeeper'));
await page.getByTestId('history-toggle').click();
await page.getByTestId('history-attempt').first().waitFor();
const histText = await page.getByTestId('history-panel').innerText();
check('history shows the completed lesson and its ledger', histText.includes('Completed') && !histText.includes('Approved') && histText.includes('Completion') && histText.includes('Ability: Timekeeper'));

// Void a decision of a completed lesson: an offsetting entry, the original kept.
const VOID_REASON = 'Team asked to reconsider decision 3';
const w1Decisions = (await history(1)).attempts[0].decisions;
const d3Index = w1Decisions.findIndex((d) => d.decisionKey === 'd3' && !d.voided);
const d3 = w1Decisions[d3Index];
await page.getByTestId('history-decision').nth(d3Index).getByTestId('history-void').click();
await fillReason(VOID_REASON);
await wait(800);
const afterVoid = await teamCard(1);
const h1 = await history(1);
// Decision 4's strongest move still follows Decision 2's, so the miss stays won back: no recovery is lost.
const w1Events = h1.attempts[0].events;
const lostRecovery = w1Events
  .filter((e) => e.kind === 'void' && e.reason?.startsWith('Recovery recalculated after a void'))
  .reduce((n, e) => n + (w1Events.find((x) => x.id === e.refEventId && x.kind === 'recovery')?.xp ?? 0), 0);
check(
  'voiding a decision of a completed lesson removes what it earned (the streak after the miss still holds)',
  lostRecovery === 0 && afterVoid.progress!.xp === afterW1.progress!.xp - d3.xp - lostRecovery,
  `${afterW1.progress!.xp} → ${afterVoid.progress!.xp} (recovery −${lostRecovery})`,
);
check('history keeps the decision, struck through, with the void entry and reason', !!h1.attempts[0].decisions.find((d) => d.id === d3.id)?.voided && h1.attempts[0].events.some((e) => e.kind === 'void' && e.reason === VOID_REASON));
check('the history table marks the voided decision', (await page.getByTestId('history-decision').nth(d3Index).getAttribute('data-voided')) === 'true');
await page.getByTestId('history-panel').screenshot({ path: `${OUT}/03-history.png` });
await page.getByTestId('history-toggle').click();

// ---------- Week 2, with a mid-lesson void; completing it adds the growth at once ----------
await openWeek(2);
check('Week 2 is up next', (await page.getByTestId('hotspot-2').getAttribute('data-status')) === 'next');
await page.getByTestId('start-lesson').click();
await page.getByTestId('lesson').waitFor();
check('Week 2 starts on its title screen', (await step()) === 'intro' && (await stageText()).includes('The Rainy Saturday'));
await toDecisions();
check('Decision 1 is the worried caller', (await step()) === 'd1:present' && (await stageText()).includes('ALL day'));
await press('2'); // B: the public reply, locked by mistake
await holdKey('Enter');
await wait(5500);
await page.getByTestId('panel-void').click();
await fillReason('Locked B by mistake; the team chose C');
check('a mid-lesson void returns to the decision with nothing locked', (await step()) === 'd1:present' && (await page.getByTestId('lesson-present').getAttribute('data-locked')) !== 'true');
await presentation();
await playDecision(3); // C, strongest
check('Decision 2 shows the variant for a good first reply', (await step()) === 'd2:present' && (await page.getByTestId('variant').innerText()).includes('thumbs-up'));
await playDecision(1); // A, strongest
await playDecision(4); // D, strongest
check('Decision 4 closes the loop with the nervous new client', (await step()) === 'd4:present');
await playDecision(2); // B, strongest
check('the lesson reaches the Wrap', (await step()) === 'takeaway');
const beforeW2 = await teamCard(1);
await holdKey('Enter'); // complete
await page.locator('[data-testid="lesson-summary"][data-approved="true"]').waitFor();
await wait(1500);
check('the stage says the growth was added, with no approval step', (await page.getByTestId('approval-chip').innerText()).includes('Added to progress'));
const afterW2 = await teamCard(1);
check(
  'completing adds 140 XP for four strongest moves (the team is already back on pace: no recovery to add)',
  afterW2.progress!.xp === beforeW2.progress!.xp + 140,
  `${beforeW2.progress!.xp} → ${afterW2.progress!.xp}`,
);
check('two completed lessons reach the Developing stage with both abilities', afterW2.progress!.stage === 2 && afterW2.progress!.stageName === 'Developing' && afterW2.progress!.abilities.join() === 'Timekeeper,Connector');
check('the stage announces the new stage', (await page.getByTestId('level-up').innerText()).includes('Developing'));
check('the Connector ability shows on the summary', (await page.getByTestId('summary-ability').innerText()) === 'Connector');
await press('h');
await wait(400);
await page.screenshot({ path: `${OUT}/04-week2-new-stage.png` });
await press('h');

// ---------- A discussion bonus, added from Facilitator Mode after completing ----------
await facilitator();
const BONUS_REASON = 'Excellent debate about the public reply in D1';
check('the panel says the growth was added and offers a bonus', (await page.getByTestId('approved-note').innerText()).includes("Added to the team's totals") && (await page.getByTestId('toggle-bonus').count()) === 1);
await page.getByTestId('toggle-bonus').check();
await page.getByTestId('bonus-xp').fill('10');
await page.getByTestId('bonus-empathy-plus').click();
await page.getByTestId('bonus-empathy-plus').click();
await page.getByTestId('bonus-empathy-plus').click(); // capped at 2
check('a bonus without a reason cannot be added', (await page.getByTestId('bonus-problem').innerText()).includes('needs a reason'));
check('the bonus is capped at 2 trait points', (await page.getByTestId('bonus-empathy').innerText()) === '2');
await page.getByTestId('bonus-xp').fill('20');
check('the bonus is capped at 15 XP', (await page.getByTestId('bonus-problem').innerText()).includes('0 to 15 XP'));
await page.getByTestId('bonus-xp').fill('10');
await page.getByTestId('bonus-reason').fill(BONUS_REASON);
await page.getByTestId('lesson-panel').screenshot({ path: `${OUT}/01-bonus-form.png` });
await holdOn(/^Hold to add the bonus.*\(press and hold\)$/);
await page.getByTestId('award-bonus').waitFor();
await wait(1200);
const afterBonus = await teamCard(1);
check('the bonus is added to the totals once', afterBonus.progress!.xp === afterW2.progress!.xp + 10, `${afterW2.progress!.xp} → ${afterBonus.progress!.xp}`);
check('only one bonus per lesson: the offer is gone', (await page.getByTestId('toggle-bonus').count()) === 0);
check('the stage shows the bonus amount', (await page.getByTestId('bonus-row').innerText()).includes('+10 XP'));
await scanStage('Week 2 summary', [BONUS_REASON]);
await presentation();
await press('h');
await wait(400);
await page.screenshot({ path: `${OUT}/02-week2-bonus.png` });
await press('h');
const h2 = await history(1);
check('the mid-lesson void is kept in the history with its reason', h2.attempts[0].decisions.some((d) => d.voided?.reason === 'Locked B by mistake; the team chose C'));
check('history keeps the bonus with its private reason', h2.attempts[0].events.some((e) => e.kind === 'bonus' && e.reason === BONUS_REASON && e.xp === 10));
await press('n'); // back to the office
await page.getByTestId('office').waitFor();
await wait(800);
await page.screenshot({ path: `${OUT}/05-office-developing.png` });
const emblems = page.getByTestId('office-emblems');
check(
  'the office shows an emblem at each earned destination (Timekeeper at the desk, Connector in collaboration)',
  (await emblems.getAttribute('data-count')) === '2' &&
    (await page.getByTestId('office-emblem-1').getAttribute('data-ability')) === 'Timekeeper' &&
    (await page.getByTestId('office-emblem-2').getAttribute('data-ability')) === 'Connector',
);
const emblemStroke = await page.getByTestId('office-emblem-1').locator('[data-role="flag"]').getAttribute('fill');
const harborAccent = paletteHex((await teamCard(1)).paletteKey);
check('emblems use the team colour', emblemStroke?.toLowerCase() === harborAccent.toLowerCase(), `${emblemStroke} vs ${harborAccent}`);
check(
  'each earned ability also puts its prop in the office (hourglass on the desk, mugs on the round table)',
  (await page.locator('[data-testid^="office-prop-"]').count()) === 2 &&
    (await page.getByTestId('office-prop-1').getAttribute('data-ability')) === 'Timekeeper' &&
    (await page.getByTestId('office-prop-2').getAttribute('data-ability')) === 'Connector',
);
check('the week marker names the earned ability for screen readers', ((await page.getByTestId('hotspot-1').getAttribute('aria-label')) ?? '').includes('Timekeeper ability earned'));
await facilitator();

// ---------- Replay Week 2 as practice (Week 1 has a voided answer waiting: no practice until it is answered) ----------
await openWeek(1);
check('while an answer waits to be given again, the card offers that and no practice', (await page.getByTestId('redo-lesson').count()) === 1 && (await page.getByTestId('replay-lesson').count()) === 0);
await openWeek(2);
await page.getByTestId('replay-lesson').click();
await page.getByTestId('lesson').waitFor();
check('a replay is marked Practice on stage', await page.getByTestId('practice-tag').isVisible());
await presentation();
await toDecisions();
await playDecision(3);
await playDecision(1);
await playDecision(4);
await playDecision(2);
await press('n');
await holdKey('Enter');
await page.getByTestId('lesson-summary').waitFor();
check('the replay summary says practice and strikes through the decision XP', (await page.getByTestId('lesson-summary').getAttribute('data-replay')) === 'true' && (await stageText()).includes('Practice complete') && (await page.getByTestId('proposed-xp').innerText()).includes('+0 XP'));
await facilitator();
check('the panel explains that a replay earns nothing again', (await page.getByTestId('approved-note').innerText()).includes('Practice recorded') && (await page.getByTestId('toggle-adjustment').count()) === 0);
await page.getByTestId('toggle-bonus').check();
await page.getByTestId('bonus-xp').fill('5');
await page.getByTestId('bonus-reason').fill('Much clearer reasoning on the replay');
const beforeReplay = await teamCard(1);
await holdOn(/^Hold to add the bonus.*\(press and hold\)$/);
await page.getByTestId('award-bonus').waitFor();
await wait(1200);
const afterReplay = await teamCard(1);
check('the replay adds only its bonus: no decision XP, completion or ability again', afterReplay.progress!.xp === beforeReplay.progress!.xp + 5 && afterReplay.progress!.abilities.join() === 'Timekeeper,Connector' && afterReplay.progress!.lessonsCompleted === 2);
const h3 = await history(1);
check('history shows the replay as its own attempt with only the bonus', h3.attempts[0].kind === 'replay' && h3.attempts[0].events.map((e) => e.kind).join() === 'bonus');
await scanStage('replay summary', ['Much clearer reasoning on the replay']);
await page.screenshot({ path: `${OUT}/06-replay-facilitator.png` });
await endSession();

// ---------- Team Summit: abandon a lesson, open a week early, separation ----------
await startSession('Team Summit');
await openWeek(1);
await page.getByTestId('start-lesson').click();
await page.getByTestId('lesson').waitFor();
await toDecisions();
await press('1');
await holdKey('Enter');
await wait(400);
await page.getByTestId('panel-abandon').click();
await fillReason('Ran out of time; restarting next week');
await page.getByTestId('office').waitFor();
await openWeek(1);
check('a team with no completed lessons has no office emblems', (await page.getByTestId('office-emblems').getAttribute('data-count')) === '0');
check('an abandoned lesson awards nothing and the week opens again', (await page.getByTestId('start-lesson').count()) === 1 && (await teamCard(2)).progress!.xp === 0);
const hs = await history(2);
check('history keeps the abandoned lesson and its reason', hs.attempts[0].status === 'abandoned' && hs.attempts[0].abandonReason === 'Ran out of time; restarting next week');

await openWeek(2);
check('Week 2 is locked for a team that has not done Week 1', (await page.getByTestId('hotspot-2').getAttribute('data-status')) === 'locked' && (await page.getByTestId('locked-note').innerText()).includes('Week 1 comes first'));
await page.getByTestId('unlock-week').click();
await fillReason('Team missed Week 1; catching up next session');
await wait(800);
check('opening Week 2 early lets it start out of order', (await page.getByTestId('hotspot-2').getAttribute('data-status')) === 'open' && (await page.getByTestId('start-lesson').count()) === 1);
await page.screenshot({ path: `${OUT}/07-week2-opened-early.png` });
check('the history panel follows the session team', (await page.getByTestId('history-panel').innerText()).includes('Team Summit'));
const blocked = await api('GET', '/api/teams/1/history');
check("during Team Summit's session, Team Harbor's history is refused", blocked.status === 403);
await presentation();
await press('h');
await wait(300);
await page.getByTestId('hotspot-2').click();
await wait(600);
check('Presentation Mode hides the open-early control', (await page.getByTestId('unlock-week').count()) === 0);
await press('h');
await facilitator();
await endSession();

// Academy Stage 3: back home to Event Services (its modules still coming soon): the stage reached stays.
const harborBack = await api('PUT', '/api/teams/1/identity', { ...identityOf(await teamCard(1)), departmentId: 'web-services' });
const harbor = (await teamCard(1)).progress!;
check('moving back to Event Services keeps the Developing stage reached (never lower)', harborBack.status === 200 && harbor.stage === 2 && harbor.overall?.total === 8, JSON.stringify({ stage: harbor.stage, overall: harbor.overall }));
await api('POST', '/api/departments/events/remove', {});
check('the Events department is removed again', !(await api('GET', '/api/state')).body.academy.departments.some((d: { id: string }) => d.id === 'events'));

// Review screenshot: every emblem placed at once (the eight abilities shown as if earned, in this
// browser only, so each pennant's spot can be checked; nothing is written).
const preview = await (await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 2 })).newPage();
await preview.route('**/api/state', async (route) => {
  const r = await route.fetch();
  const j = (await r.json()) as { teams: TeamCard[] };
  for (const t of j.teams) if (t.progress) t.progress.abilities = lessonAbilities;
  await route.fulfill({ response: r, json: j });
});
await preview.goto(BASE);
await preview.evaluate(() => {
  sessionStorage.setItem('ssa-mode', 'presentation');
  localStorage.setItem('ssa-last-team', '1');
});
await preview.reload();
await preview.getByTestId('auth-form').or(preview.getByTestId('presentation-mode')).first().waitFor();
if (await preview.getByTestId('auth-form').count()) {
  await preview.getByTestId('passphrase').fill(PASS);
  await preview.getByTestId('auth-submit').click();
}
await preview.getByTestId('presentation-mode').waitFor();
await preview.keyboard.press('h');
await preview.locator('[data-front="true"]').getByRole('button').click();
await preview.getByTestId('office').waitFor();
await preview.mouse.move(1900, 20);
await preview.waitForTimeout(1200);
check(
  'all eight emblems and props can stand in the office at once',
  (await preview.getByTestId('office-emblems').getAttribute('data-count')) === '8' && (await preview.locator('[data-testid^="office-prop-"]').count()) === 8,
);
await preview.screenshot({ path: `${OUT}/08-office-all-emblems.png` });

check('no private reason appeared on the stage', leaks.length === 0, leaks.join(' | '));
check('no console errors', consoleErrors.length === 0, consoleErrors.join(' | '));
const unexpected = httpErrors.filter((e) => !/\/api\/teams\/1\/history 403/.test(e));
check('no unexpected HTTP errors', unexpected.length === 0, unexpected.join(' | '));
await browser.close();
console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
