// Browser walkthrough of the sign-in tools, corrections and the audience window:
// - the facilitator sets a presenter passphrase and changes their own passphrase (Sign-in panel);
// - a correction outside a lesson during the team's session (History panel);
// - the audience window: opens from the facilitator window, mirrors the stage (office, lesson,
//   selection, a lock-in held from the audience window's keyboard), shows nothing private, and
//   closes from the facilitator window;
// - the presenter signs in on another browser: presenter view, no teams, data or sign-in panels,
//   the server refuses facilitator actions; turning the presenter sign-in off signs them out;
// - a forgotten passphrase is reset with the setup code from the sign-in screen.
// Run after day7.ts on the same database, with `npm run local` running.
// Usage: npx tsx e2e/day8.ts [baseUrl] [screenshotDir]   (CHROME_PATH overrides the Chrome location)
import { chromium, type Page } from 'playwright-core';
import { mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { AppState, TeamHistory, TeamLessonState } from '../shared/types';
import type { Lesson } from '../shared/schema';
import { holdTestId } from './hold';
import { closeAdmin, openAdmin } from './admin';

const BASE = process.argv[2] ?? 'http://127.0.0.1:47800';
const OUT = process.argv[3] ?? 'test-results/day8';
const PASS = 'a quiet harbor at seven';
const NEW_PASS = 'a quiet harbor at eight';
const PRESENTER = 'a calm voice on the call';
const SETUP_CODE = /^SETUP_CODE=(.*)$/m.exec(readFileSync('.env.local', 'utf8'))?.[1]?.trim() ?? '';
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
const watch = (p: Page, who: string) => {
  p.on('console', (m) => m.type() === 'error' && !m.text().startsWith('Failed to load resource') && consoleErrors.push(`${who}: ${m.text()}`));
  p.on('pageerror', (e) => consoleErrors.push(`${who}: ${e.message}`));
  p.on('response', (r) => r.status() >= 400 && httpErrors.push(`${who} ${r.request().method()} ${new URL(r.url()).pathname} ${r.status()}`));
};
watch(page, 'facilitator');
const wait = (ms: number, p: Page = page) => p.waitForTimeout(ms);
const getJson = <T>(path: string, p: Page = page) => p.evaluate(async (u) => (await fetch(u)).json(), path) as Promise<T>;
const status = (path: string, p: Page) => p.evaluate(async (u) => (await fetch(u)).status, path);
const state = () => getJson<AppState>('/api/state');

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
async function signIn(p: Page, passphrase: string) {
  await p.goto(BASE);
  await p.getByTestId('auth-form').or(p.getByTestId('facilitator-mode')).first().waitFor();
  if (await p.getByTestId('auth-form').count()) {
    await p.getByTestId('passphrase').fill(passphrase);
    await p.getByTestId('auth-submit').click();
    await p.getByTestId('facilitator-mode').or(p.getByTestId('presentation-mode')).first().waitFor();
  }
}

// ---------- Facilitator: Sign-in panel ----------
await signIn(page, PASS);
await page.evaluate(() => {
  sessionStorage.setItem('ssa-mode', 'facilitator');
  sessionStorage.setItem('ssa-screen', 'home');
  localStorage.setItem('ssa-last-team', '1');
});
await page.reload();
await page.getByTestId('facilitator-mode').waitFor();
check('the facilitator view is labelled as such', (await page.getByTestId('view-label').innerText()).includes('FACILITATOR VIEW'));
await openAdmin(page, 'signin');
await page.getByTestId('signin-toggle').click();
check('the presenter sign-in starts off', (await page.getByTestId('presenter-state').innerText()).includes('off'));
await page.getByTestId('presenter-new').fill(PASS);
await page.getByTestId('presenter-confirm').fill(PASS);
await page.getByTestId('presenter-save').click();
await page.getByTestId('presenter-passphrase').getByRole('alert').waitFor();
check('the presenter passphrase must differ from the facilitator passphrase', (await page.getByTestId('presenter-passphrase').getByRole('alert').innerText()).includes('different'));
await page.getByTestId('presenter-new').fill(PRESENTER);
await page.getByTestId('presenter-confirm').fill(PRESENTER);
await page.getByTestId('presenter-save').click();
await page.getByTestId('presenter-passphrase').getByRole('status').waitFor();
check('the presenter passphrase is saved and shows as on', (await page.getByTestId('presenter-state').innerText()).includes('on'));

await page.getByTestId('current-passphrase').fill('not my passphrase');
await page.getByTestId('new-passphrase').fill(NEW_PASS);
await page.getByTestId('confirm-passphrase').fill(NEW_PASS);
await page.getByTestId('save-passphrase').click();
await page.getByTestId('change-passphrase').getByRole('alert').waitFor();
check('a wrong current passphrase is refused', (await page.getByTestId('change-passphrase').getByRole('alert').innerText()).includes('not correct'));
await page.getByTestId('current-passphrase').fill(PASS);
await page.getByTestId('save-passphrase').click();
await page.getByTestId('change-passphrase').getByRole('status').waitFor();
check('the facilitator passphrase changes and this browser stays signed in', (await getJson<{ signedIn: boolean }>('/api/auth/status')).signedIn);
await page.getByTestId('signin-panel').screenshot({ path: `${OUT}/01-signin-panel.png` });
await axeScan(page, 'Admin with the Sign-in panel open');
await closeAdmin(page);

// ---------- Correction outside a lesson ----------
await page.getByRole('radiogroup', { name: 'Team for this session' }).getByText('Team Harbor').click();
await holdTestId(page, 'start-session');
await page.getByTestId('running-session').waitFor();
const xpBefore = (await state()).teams.find((t) => t.id === 1)!.progress!.xp;
await page.getByTestId('history-toggle').click();
await page.getByTestId('add-correction').click();
check('a correction needs a change and a reason before it can be saved', (await page.getByTestId('correction-problem').innerText()).length > 0);
await page.getByTestId('correction-xp').fill('10');
await page.getByTestId('correction-empathy-plus').click();
await page.getByTestId('editor-correction').getByPlaceholder(/./).fill('Led the debrief for the whole room');
// The first save reaches the server but its answer is lost on the way back (a Wi-Fi drop).
let correctionPosts = 0;
await page.route('**/api/teams/1/corrections', async (route) => {
  correctionPosts++;
  await route.fetch();
  await route.abort('connectionfailed');
});
await holdTestId(page, 'save-correction');
await page.getByTestId('correction-problem').filter({ hasText: 'No answer' }).waitFor();
check('a lost answer says so and asks to hold again', correctionPosts === 1);
await page.unroute('**/api/teams/1/corrections');
await holdTestId(page, 'save-correction');
await page.getByTestId('history-correction').first().waitFor();
await wait(500);
check('the retried correction is listed once', (await page.getByTestId('history-correction').count()) === 1);
const afterCorrection = (await state()).teams.find((t) => t.id === 1)!.progress!;
check('the correction adds XP and the trait point once, though it was sent twice', afterCorrection.xp === xpBefore + 10 && afterCorrection.traits.empathy === 11, `${xpBefore} → ${afterCorrection.xp} XP, empathy ${afterCorrection.traits.empathy}`);
check('the history lists it with its reason', (await page.getByTestId('history-correction').first().innerText()).includes('Led the debrief'));
const history = await getJson<TeamHistory>('/api/teams/1/history');
check('the server records it as a correction outside any lesson', history.corrections.length === 1 && history.attempts.every((a) => a.events.every((e) => e.reason !== 'Led the debrief for the whole room')));
await page.getByTestId('history-panel').screenshot({ path: `${OUT}/02-correction.png` });
await page.getByTestId('history-toggle').click();

// ---------- Audience window ----------
// A write waiting in this browser's queue must be sent by the facilitator window only, never by the
// audience window (they share browser storage): plant a harmless probe and watch for it.
const probeRequests: string[] = [];
context.on('request', (r) => r.url().includes('probe=audience') && probeRequests.push(r.url()));
const savedQueue = await page.evaluate(() => {
  const old = localStorage.getItem('ssa-write-queue');
  localStorage.setItem('ssa-write-queue', JSON.stringify([{ key: 'probe', method: 'GET', path: '/api/health?probe=audience' }]));
  return old;
});
const [audience] = await Promise.all([context.waitForEvent('page'), page.getByTestId('go-audience').click()]);
watch(audience, 'audience');
await audience.setViewportSize({ width: 1280, height: 720 });
await audience.getByTestId('audience-view').waitFor();
await audience.locator('[data-testid="audience-view"][data-connected="true"]').waitFor({ timeout: 8000 });
check('the audience window opens and links to the facilitator window', true);
await wait(1500, audience);
check('the audience window sends nothing from the shared write queue', probeRequests.length === 0, `${probeRequests.length} probe requests`);
await page.evaluate((old) => (old === null ? localStorage.removeItem('ssa-write-queue') : localStorage.setItem('ssa-write-queue', old)), savedQueue);
// Record every snapshot the audience window receives, to check what it holds (not only what it draws).
await audience.evaluate(() => {
  const w = window as unknown as { __snaps: string[] };
  w.__snaps = [];
  new BroadcastChannel('ssa-stage').onmessage = (e) => e.data?.type === 'snapshot' && w.__snaps.push(JSON.stringify(e.data));
});
await page.getByTestId('audience-status').waitFor({ timeout: 8000 });
check('the facilitator window shows that the audience window is open', (await page.getByTestId('audience-status').innerText()).includes('Audience window open'));
check('the facilitator window keeps its control panel', (await page.getByTestId('facilitator-panel').count()) === 1);
const audienceText = async () => audience.getByTestId('audience-view').innerText();
check('the audience window shows the stage only: no panel, no private label', (await audience.getByTestId('facilitator-panel').count()) === 0 && !(await audienceText()).includes('FACILITATOR VIEW'));
check('the audience window shows the team ring like the facilitator stage', (await audience.getByTestId('carousel').count()) === 1);

await page.getByTestId('nav-office').click();
await audience.getByTestId('office').waitFor({ timeout: 4000 });
check('switching to the office in the facilitator window switches the audience window', true);
await audience.keyboard.press('1');
await page.getByTestId('destination-card').waitFor({ timeout: 4000 });
await audience.getByTestId('destination-card').waitFor({ timeout: 4000 });
check('a key pressed in the audience window acts in the facilitator window (1 opens Week 1)', (await page.getByTestId('destination-card').getAttribute('data-week')) === '1' && (await audience.getByTestId('destination-card').getAttribute('data-week')) === '1');
check('the audience window shows no facilitator-only buttons', (await audience.getByTestId('unlock-week').count()) === 0);
await page.getByTestId('start-lesson').click();
await audience.getByTestId('lesson').waitFor({ timeout: 4000 });
check('starting the lesson shows it in the audience window', (await audience.getByTestId('lesson').getAttribute('data-step')) === 'intro');
// Hook, Teach slides and Model: the presenter window shows each script, the audience window never does.
const { lesson: week1 } = await getJson<{ lesson: Lesson }>('/api/lessons/1');
const scriptTexts = [
  week1.hook.script.say,
  week1.hook.script.listenFor,
  ...week1.teach.flatMap((t) => [t.script.talk, t.script.example, t.script.check]),
  week1.model.script.setup,
  week1.model.script.read,
  ...week1.model.script.pointOut,
  week1.wrap.script.say,
  week1.wrap.script.round,
  week1.wrap.script.card,
  week1.practiceCard.setup,
  ...week1.practiceCard.roles.map((r) => r.brief),
  ...week1.practiceCard.steps,
  ...week1.practiceCard.checklist,
];
const plain = (t: string) => t.replace(/[“”]/g, '"').replace(/[‘’]/g, "'");
let scriptsShownToPresenter = 0;
const scriptsOnAudience: string[] = [];
for (let i = 0; i < 12 && (await page.getByTestId('lesson').getAttribute('data-step')) !== 'd1:present'; i++) {
  await audience.keyboard.press('ArrowRight');
  await wait(450);
  const at = await page.getByTestId('lesson').getAttribute('data-step');
  if (at === 'hook' || at === 'model' || at?.startsWith('teach:')) {
    if (await page.locator('[data-testid^="script-"]').count()) scriptsShownToPresenter++;
    const seen = plain(await audienceText());
    scriptsOnAudience.push(...scriptTexts.filter((t) => seen.includes(plain(t).slice(0, 40))).map((t) => `${at}: ${t.slice(0, 30)}`));
    if (at === 'teach:1') {
      await wait(700);
      await audience.screenshot({ path: `${OUT}/02-audience-teach-1.png` });
      await page.screenshot({ path: `${OUT}/02-presenter-teach-1.png` });
    }
    if (at === 'model') {
      await wait(700);
      await audience.screenshot({ path: `${OUT}/02-audience-model.png` });
      await page.screenshot({ path: `${OUT}/02-presenter-model.png` });
    }
  }
}
check('the presenter window shows the script for the Hook, every Teach slide and the Model', scriptsShownToPresenter === 2 + week1.teach.length, String(scriptsShownToPresenter));
check('the audience window shows none of the scripts or the practice card at those steps', scriptsOnAudience.length === 0, scriptsOnAudience.join(' | '));
await wait(300);
check('arrow keys in the audience window step the lesson in both windows', (await page.getByTestId('lesson').getAttribute('data-step')) === 'd1:present' && (await audience.getByTestId('lesson').getAttribute('data-step')) === 'd1:present');
await page.keyboard.press('2');
await wait(400);
check('a choice selected in the facilitator window shows in the audience window', (await audience.getByTestId('lesson-present').getAttribute('data-selected')) === 'B');
// While someone types in the facilitator window, keys from the audience window do nothing.
await page.getByTestId('history-toggle').click();
await page.getByTestId('add-correction').click();
await page.getByTestId('editor-correction').getByPlaceholder(/./).focus();
await audience.keyboard.press('3');
await wait(400);
check('a key from the audience window does nothing while a field in the facilitator window has focus', (await page.getByTestId('lesson-present').getAttribute('data-selected')) === 'B');
await page.getByTestId('history-corrections').getByRole('button', { name: 'Cancel' }).click();
await page.getByTestId('history-toggle').click();
await audience.keyboard.down('Enter');
await wait(1100);
await audience.keyboard.up('Enter');
await wait(800);
const lessonState = await getJson<TeamLessonState>('/api/teams/1/lesson');
check('holding Enter in the audience window locks the choice in (saved once)', lessonState.decisions.length === 1 && lessonState.decisions[0].choiceKey === 'B');
check('the audience window shows the feedback after the lock-in', (await audience.getByTestId('lesson').getAttribute('data-step'))?.startsWith('d1:') ?? false);
const shared = await audienceText();
const privateNotes = await page.getByTestId('private-notes').innerText();
const privateLine = privateNotes.split('\n').map((l) => l.trim()).find((l) => l.split(' ').length >= 6) ?? '';
check('nothing from the private notes appears in the audience window', !shared.includes('Private notes') && (!privateLine || !shared.includes(privateLine)), privateLine.slice(0, 50));
const fullLesson = week1;
const guideTexts = [...scriptTexts, ...fullLesson.decisions.flatMap((d) => [...d.facilitatorPrompts, d.debriefGuidance, ...d.choices.flatMap((c) => [c.rationale, c.workplaceExample])])];
const received = await audience.evaluate(() => (window as unknown as { __snaps: string[] }).__snaps);
const leaked = guideTexts.filter((t) => received.some((m) => m.includes(JSON.stringify(t).slice(1, -1))));
check(
  'the audience window never receives Facilitator Guide text (scripts, practice card, prompts, rationale, examples)',
  received.some((m) => m.includes(JSON.stringify(fullLesson.decisions[0].scenario).slice(1, -1))) && leaked.length === 0,
  `${received.length} snapshots, ${guideTexts.length} guide texts, ${leaked.length} received`,
);
await audience.screenshot({ path: `${OUT}/03-audience-window.png` });
await page.screenshot({ path: `${OUT}/04-facilitator-window.png` });
await axeScan(audience, 'audience window');

await page.getByTestId('close-audience').click();
await audience.waitForEvent('close', { timeout: 4000 }).catch(() => undefined);
check('Close it closes the audience window', audience.isClosed());
await page.getByTestId('go-audience').waitFor({ timeout: 8000 });
check('the facilitator window offers to open it again', true);

// ---------- Presenter on another browser ----------
const presenterContext = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
const pres = await presenterContext.newPage();
watch(pres, 'presenter');
await signIn(pres, PRESENTER);
await pres.getByTestId('facilitator-mode').waitFor();
check('the presenter passphrase signs in to the presenter view', (await pres.getByTestId('view-label').innerText()).includes('PRESENTER VIEW'));
check('the presenter sees the session and the lesson controls', (await pres.getByTestId('running-session').count()) === 1);
check(
  'the presenter has no team details, teams, data or sign-in panels',
  (await pres.getByTestId('identity-editor').count()) === 0 &&
    (await pres.getByTestId('data-panel').count()) === 0 &&
    (await pres.getByTestId('signin-panel').count()) === 0 &&
    (await pres.getByTestId('presenter-note').count()) === 1 &&
    (await pres.getByTestId('go-admin').count()) === 0,
);
const refused = await Promise.all(['/api/export', '/api/backups', '/api/results'].map((u) => status(u, pres)));
check('the server refuses facilitator-only requests from the presenter', refused.every((s) => s === 403), refused.join(', '));
await wait(900, pres);
await pres.screenshot({ path: `${OUT}/05-presenter-view.png` });

await openAdmin(page, 'signin');
if ((await page.getByTestId('presenter-off').count()) === 0) await page.getByTestId('signin-toggle').click();
await holdTestId(page, 'presenter-off');
await page.getByTestId('presenter-passphrase').getByRole('status').waitFor();
check('the facilitator turns the presenter sign-in off', (await page.getByTestId('presenter-state').innerText()).includes('off'));
await pres.reload();
await pres.getByTestId('auth-form').waitFor();
check('the presenter is signed out', true);
await pres.getByTestId('passphrase').fill(PRESENTER);
await pres.getByTestId('auth-submit').click();
await pres.getByTestId('auth-form').getByRole('alert').waitFor();
check('the old presenter passphrase no longer works', (await pres.getByTestId('auth-form').getByRole('alert').innerText()).includes('not correct'));
await presenterContext.close();
await closeAdmin(page);

// ---------- End the session, sign out, forgotten passphrase ----------
// Finish the Week 1 lesson started above (through the API), so there is a past lesson to correct
// later on. Completing it adds its growth at once (no approval step).
const finished = await page.evaluate(async () => {
  const headers = { 'Content-Type': 'application/json' };
  const attemptId = (await (await fetch('/api/teams/1/lesson')).json()).attempt.id as string;
  for (const [k, c] of [['d2', 'D'], ['d3', 'C'], ['d4', 'A']])
    await fetch(`/api/attempts/${attemptId}/decisions`, { method: 'POST', headers, body: JSON.stringify({ id: crypto.randomUUID(), decisionKey: k, choiceKey: c }) });
  const done = await fetch(`/api/attempts/${attemptId}/complete`, { method: 'POST', headers, body: '{}' });
  return done.ok && !!(await done.json()).attempt?.approvedAt;
});
check('the Week 1 lesson is finished and its growth recorded', finished);
const beforeReset = (await state()).teams.find((t) => t.id === 1)!.progress!.xp;
await page.getByTestId('panel-exit-lesson').click().catch(() => undefined);
await holdTestId(page, 'end-session');
await page.getByTestId('running-session').waitFor({ state: 'detached' });
await page.getByRole('button', { name: 'Sign out' }).click();
await page.getByTestId('auth-form').waitFor();
await page.getByTestId('forgot-toggle').click();
check('the sign-in screen offers a reset with the setup code', (await page.getByTestId('auth-form').innerText()).includes('setup code'));
await page.getByTestId('setup-code').fill('not the setup code');
await page.getByTestId('passphrase').fill(PASS);
await page.getByTestId('passphrase-confirm').fill(PASS);
await page.getByTestId('auth-submit').click();
await page.getByTestId('auth-form').getByRole('alert').waitFor();
check('a wrong setup code is refused', (await page.getByTestId('auth-form').getByRole('alert').innerText()).includes('not correct'));
await page.getByTestId('auth-form').screenshot({ path: `${OUT}/06-forgot-passphrase.png` });
await axeScan(page, 'forgotten passphrase screen');
await page.getByTestId('setup-code').fill(SETUP_CODE);
await page.getByTestId('auth-submit').click();
await page.getByTestId('facilitator-mode').waitFor();
check('the setup code sets a new passphrase and signs in', (await page.getByTestId('view-label').innerText()).includes('FACILITATOR VIEW'));
await page.getByRole('button', { name: 'Sign out' }).click();
await page.getByTestId('passphrase').fill(PASS);
await page.getByTestId('auth-submit').click();
await page.getByTestId('facilitator-mode').waitFor();
check('the reset passphrase signs in again; the changed one is gone', true);
check('the team’s learning data is untouched by the reset', (await state()).teams.find((t) => t.id === 1)!.progress!.xp === beforeReset);

// ---------- Correct a past lesson: Admin → History & corrections ----------
type Results = { teams: { id: number; sessions: number }[] };
const sessionsBefore = (await getJson<Results>('/api/results')).teams.find((t) => t.id === 1)!.sessions;
await openAdmin(page, 'history');
await page.getByTestId('history-team').filter({ hasText: 'Team Harbor' }).click();
await page.getByTestId('history-attempt').first().waitFor();
check(
  'between sessions any team’s record can be read in Admin, but not changed',
  (await page.getByTestId('history-void').count()) === 0 && (await page.getByTestId('correct-lesson').count()) === 0 && (await page.getByTestId('open-corrections').count()) === 1,
);
await holdTestId(page, 'open-corrections');
await page.getByTestId('corrections-open').waitFor();
const opened = await state();
check('holding opens Team Harbor’s record for corrections only', opened.session?.teamId === 1 && opened.session?.purpose === 'corrections');
const lessonRefused = await page.evaluate(async () => (await fetch('/api/teams/1/attempts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: crypto.randomUUID(), week: 2, replay: false }) })).status);
check('no lesson starts while the record is open for corrections', lessonRefused === 409);
const xpBeforeLesson = opened.teams.find((t) => t.id === 1)!.progress!.xp;
const approvedRow = page.locator('[data-testid="history-attempt"][data-status="Completed"]').first();
await approvedRow.getByTestId('correct-lesson').click();
await approvedRow.getByTestId('correction-form').waitFor();
const earned = (await getJson<TeamHistory>('/api/teams/1/history')).attempts.find((a) => a.status === 'completed' && a.earnings)!.earnings!;
const earnedCard = approvedRow.getByTestId('correction-context');
check(
  'the correction form shows what the lesson earned by source, the team’s traits and where each trait scores',
  (await earnedCard.innerText()).includes(`This lesson counts ${earned.xp.total} XP`) &&
    (await earnedCard.getByTestId('earned-sources').innerText()).includes(`decisions ${earned.xp.decisions}`) &&
    (await earnedCard.getByTestId('lesson-limit').innerText()).includes(`between 0 and ${earned.max.xp} XP`) &&
    (await earnedCard.getByTestId('trait-sources').locator('tbody tr').count()) >= earned.scoring.length &&
    (await earnedCard.getByTestId('trait-sources').innerText()).includes('Decision 1 +3'),
);
await approvedRow.locator('[data-testid$="-xp"]').fill('30');
await wait(200);
const overLimit = earned.xp.total + 30 > earned.max.xp;
check(
  'a correction past the lesson’s maximum is refused in the form (and on the server)',
  overLimit === (await approvedRow.getByTestId('correction-problem').innerText().catch(() => '')).includes(`between 0 and ${earned.max.xp} XP`),
  `${earned.xp.total} + 30 of ${earned.max.xp}`,
);
check('the reason hint no longer suggests a correction for a mistaken answer', !(await approvedRow.getByTestId('correction-form').getByPlaceholder(/./).getAttribute('placeholder'))!.includes('by mistake'));
await approvedRow.getByTestId('correction-form').screenshot({ path: `${OUT}/07a-correction-form.png` });
await approvedRow.locator('[data-testid$="-xp"]').fill('-5');
await approvedRow.getByTestId('correction-form').getByPlaceholder(/./).fill('Counted twice in the room');
await holdTestId(page, 'save-correction');
await approvedRow.getByTestId('lesson-corrections').waitFor();
check('the correction is listed under that lesson', (await approvedRow.getByTestId('lesson-corrections').innerText()).includes('Counted twice in the room'));
check('…and moves the team’s XP once', (await state()).teams.find((t) => t.id === 1)!.progress!.xp === xpBeforeLesson - 5);
const linked = (await getJson<TeamHistory>('/api/teams/1/history')).corrections.find((c) => c.reason === 'Counted twice in the room');
check('the server links it to that lesson', !!linked?.attemptId && linked.week === Number((await approvedRow.innerText()).match(/Week (\d)/)?.[1]));
await page.getByTestId('admin-panel-history').screenshot({ path: `${OUT}/07-correct-a-lesson.png` });
// Void Week 1's Decision 1 (a miss): it waits to be answered again at the next training session.
await approvedRow.getByTestId('history-void').first().click();
await page.getByTestId('reason-input').fill('The team asked to answer it again');
await page.getByTestId('reason-confirm').click();
await approvedRow.getByTestId('history-redo').waitFor();
check('a voided answer in a completed lesson waits to be answered again', (await approvedRow.getByTestId('history-redo').innerText()).includes('Decision 1 to answer again'));
await axeScan(page, 'Admin, History & corrections');
await holdTestId(page, 'finish-corrections');
await page.getByTestId('open-corrections').waitFor();
check('finishing closes the record again', (await state()).session === null);
check('the corrections session is not counted as a training session', (await getJson<Results>('/api/results')).teams.find((t) => t.id === 1)!.sessions === sessionsBefore);
await closeAdmin(page);

// ---------- Answer it again in the next training session, then retake the lesson ----------
await page.getByRole('radiogroup', { name: 'Team for this session' }).getByText('Team Harbor').click();
await holdTestId(page, 'start-session');
await page.getByTestId('running-session').waitFor();
// A practice run of Week 1 left unfinished (as if Replay as practice had been pressed earlier).
const practiceId = await page.evaluate(async () => {
  const id = crypto.randomUUID();
  await fetch('/api/teams/1/attempts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, week: 1, replay: true }) });
  return id;
});
await page.reload();
await page.getByTestId('running-session').waitFor();
await wait(600);
check('the team card on the ring lists the answer to redo', (await page.getByTestId('team-flags').innerText()).includes('Week 1: 1 answer to redo'));
await page.getByTestId('nav-office').click();
await page.getByTestId('office').waitFor();
await wait(600);
check(
  'the office index and the week’s marker show it in amber',
  (await page.getByTestId('index-status-1').innerText()) === 'Completed · 1 to answer again' && (await page.getByTestId('hotspot-flag-1').count()) === 1 && (await page.getByTestId('hotspot-1').getAttribute('data-flag')) === 'redo',
  await page.getByTestId('index-status-1').innerText(),
);
await page.keyboard.press('1');
await page.locator('[data-testid="destination-card"][data-week="1"]').waitFor();
await page.getByTestId('redo-lesson').waitFor({ timeout: 5000 }).catch(async () => console.log('card:', await page.getByTestId('destination-card').innerText()));
check(
  'the office card offers to answer the voided decision again (later weeks stay open)',
  (await page.getByTestId('redo-note').count()) === 1 && (await page.getByTestId('redo-lesson').count()) === 1 && (await page.getByTestId('hotspot-2').getAttribute('data-status')) === 'next',
);
check(
  'an unfinished practice run does not hide it: the card says it closes, and offers no practice while an answer waits',
  (await page.getByTestId('practice-closes').count()) === 1 && (await page.getByTestId('replay-lesson').count()) === 0 && (await page.getByTestId('resume-lesson').count()) === 0,
  await page.getByTestId('destination-card').innerText(),
);
await page.getByTestId('redo-lesson').click();
await page.getByTestId('lesson').waitFor();
check(
  'answering again closes the practice run (recorded as abandoned, nothing earned)',
  (await getJson<TeamHistory>('/api/teams/1/history')).attempts.find((a) => a.id === practiceId)?.abandonReason === 'Practice closed unfinished',
);
await wait(600);
check(
  'the lesson opens directly at that decision, marked as answered again in the panel (no lesson timing)',
  (await page.getByTestId('lesson').getAttribute('data-step')) === 'd1:present' && (await page.getByTestId('panel-redo').innerText()).includes('Decision 1') && (await page.getByTestId('timing-card').count()) === 0,
);
await page.screenshot({ path: `${OUT}/08-redo-decision.png` });
// Week 1's Decision 2 reads differently when Decision 1 was A or C: answer so that it changes.
const voidedD1 = (await getJson<TeamHistory>('/api/teams/1/history')).attempts.find((a) => a.week === 1 && a.kind === 'original' && a.status === 'completed')!.decisions.find((d) => d.decisionKey === 'd1' && d.voided)!.choiceKey;
const newD1 = ['A', 'C'].includes(voidedD1) ? 'B' : 'A';
await page.keyboard.press(newD1 === 'B' ? '2' : '1');
await page.keyboard.down('Enter');
await wait(1100);
await page.keyboard.up('Enter');
await wait(800);
const afterD1 = await getJson<TeamLessonState>('/api/teams/1/lesson');
check('a new answer that changes a later question reopens it too', JSON.stringify(afterD1.attempt?.redo) === '["d1","d2"]', JSON.stringify(afterD1.attempt?.redo));
// As in any lesson: wait out the undo, hold R to reveal the strongest move (a miss doesn't reveal it), then Next.
await wait(5000);
await page.keyboard.down('r');
await wait(1100);
await page.keyboard.up('r');
await wait(400);
for (let i = 0; i < 6 && (await page.getByTestId('lesson').getAttribute('data-step')) !== 'd2:present'; i++) {
  await page.keyboard.press('n');
  await wait(400);
}
check('Next moves on to the reopened decision', (await page.getByTestId('lesson').getAttribute('data-step')) === 'd2:present');
await page.keyboard.press('4'); // D, the strongest move
await page.keyboard.down('Enter');
await wait(1100);
await page.keyboard.up('Enter');
await wait(800);
const redone = (await state()).teams.find((t) => t.id === 1)!.progress!;
check(
  'the new answers count and nothing is left to redo',
  JSON.stringify(redone.outcomes) === (newD1 === 'B' ? '["hit","hit","hit","hit"]' : '["miss","hit","hit","hit"]') && redone.redoWeeks.length === 0,
  `${voidedD1} → ${newD1}: ${JSON.stringify(redone.outcomes)}`,
);
check('once every question has its answer again, the panel offers to finish', (await page.getByTestId('panel-finish-redo').count()) === 1);
await page.getByTestId('panel-finish-redo').click();
await wait(500);
check('finishing goes straight to the summary (Decisions 3 and 4 are not walked again)', (await page.getByTestId('lesson').getAttribute('data-step')) === 'summary');
await page.getByTestId('panel-exit-lesson').click();
await page.getByTestId('office').waitFor();
await wait(600);
await page.keyboard.press('1');
await page.locator('[data-testid="destination-card"][data-week="1"]').waitFor();
await wait(500);
check('the office shows Week 1 completed again', (await page.getByTestId('redo-note').count()) === 0 && (await page.getByTestId('hotspot-1').getAttribute('data-status')) === 'completed');
// ---------- A voided answer is given again while another lesson waits in progress ----------
const w1 = (await getJson<TeamHistory>('/api/teams/1/history')).attempts.find((a) => a.week === 1 && a.kind === 'original' && a.status === 'completed')!;
const d3 = w1.decisions.find((d) => d.decisionKey === 'd3' && !d.voided)!;
await page.evaluate(async (id) => {
  await fetch(`/api/decisions/${id}/void`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reason: 'The team asked to answer it again' }) });
}, d3.id);
await page.reload();
await page.getByTestId('running-session').waitFor();
await page.getByTestId('nav-office').click();
await page.getByTestId('office').waitFor();
await wait(600);
await page.keyboard.press('2');
await page.locator('[data-testid="destination-card"][data-week="2"]').waitFor();
await page.getByTestId('start-lesson').click();
await page.getByTestId('lesson').waitFor();
await wait(500);
for (let i = 0; i < 2; i++) {
  await page.keyboard.press('n');
  await wait(400);
}
const savedStep = await page.getByTestId('lesson').getAttribute('data-step');
await wait(800); // the step is saved
await page.getByTestId('panel-exit-lesson').click();
await page.getByTestId('office').waitFor();
await wait(500);
await page.keyboard.press('1');
await page.locator('[data-testid="destination-card"][data-week="1"]').waitFor();
await wait(500);
check(
  'with Week 2 left in progress, Week 1’s card still offers to answer its voided decision again',
  (await page.getByTestId('redo-lesson').count()) === 1 && (await page.getByTestId('running-waits').innerText()).includes('Week 2 stays in progress'),
  await page.getByTestId('destination-card').innerText(),
);
await page.getByTestId('redo-lesson').click();
await page.getByTestId('lesson').waitFor();
await wait(600);
check('it opens straight at that decision', (await page.getByTestId('lesson').getAttribute('data-step')) === 'd3:present');
await page.keyboard.press('3'); // C, the strongest move
await page.keyboard.down('Enter');
await wait(1100);
await page.keyboard.up('Enter');
await wait(800);
const week2Waiting = (await getJson<TeamLessonState>('/api/teams/1/lesson')).running;
check(
  'the answer counts, and Week 2 is still in progress',
  (await state()).teams.find((t) => t.id === 1)!.progress!.redoWeeks.length === 0 && week2Waiting?.week === 2,
  JSON.stringify(week2Waiting),
);
const stepsWalked: string[] = [];
for (let i = 0; i < 3 && (await page.getByTestId('lesson').getAttribute('data-step')) !== 'summary'; i++) {
  await page.keyboard.press('n');
  await wait(400);
  stepsWalked.push((await page.getByTestId('lesson').getAttribute('data-step')) ?? '');
}
check('Next after the last answer goes on to the summary (no debrief, no other questions)', stepsWalked.at(-1) === 'summary' && stepsWalked.every((x) => x === 'd3:feedback' || x === 'summary'), stepsWalked.join(' → '));
await page.getByTestId('panel-exit-lesson').click();
await page.getByTestId('office').waitFor();
await wait(500);
await page.keyboard.press('2');
await page.locator('[data-testid="destination-card"][data-week="2"]').waitFor();
await wait(500);
check('Week 2’s card offers to resume it', (await page.getByTestId('resume-running').count()) === 1, await page.getByTestId('destination-card').innerText());
await page.getByTestId('resume-running').click();
await page.getByTestId('lesson').waitFor();
await wait(600);
check(
  'resuming opens Week 2 where it was saved',
  (await page.getByTestId('lesson').getAttribute('data-week')) === '2' && (await page.getByTestId('lesson').getAttribute('data-step')) === savedStep,
  `${await page.getByTestId('lesson').getAttribute('data-week')} ${await page.getByTestId('lesson').getAttribute('data-step')} (saved ${savedStep})`,
);
// Set Week 2 aside again for the retake below.
await page.getByTestId('panel-abandon').click();
await page.getByTestId('reason-input').fill('Walkthrough: resumed and set aside');
await page.getByTestId('reason-confirm').click();
await page.getByTestId('office').waitFor();
await wait(600);
await page.keyboard.press('1');
await page.locator('[data-testid="destination-card"][data-week="1"]').waitFor();
await wait(500);
const historyRows = page.getByTestId('history-attempt');
if (!(await historyRows.count())) await page.getByTestId('history-toggle').click();
const week1Row = page.locator('[data-testid="history-attempt"][data-kind="original"][data-status="Completed"]').filter({ hasText: 'Week 1' }).first();
await week1Row.getByTestId('retake-lesson').click();
await page.getByTestId('reason-input').fill('Played with half the team');
await page.getByTestId('reason-confirm').click();
await page.locator('[data-testid="history-attempt"][data-status="Retaken"]').waitFor();
const retaken = (await state()).teams.find((t) => t.id === 1)!.progress!;
check('retaking keeps the first run as history and stops counting it', (await page.getByTestId('history-retaken').innerText()).includes('Played with half the team') && retaken.retakenWeeks.includes(1) && !retaken.completedWeeks.includes(1));
await page.keyboard.press('Escape');
await page.keyboard.press('1');
await page.locator('[data-testid="destination-card"][data-week="1"]').waitFor();
await wait(500);
check('Week 1 is up next again, to play from the start', (await page.getByTestId('hotspot-1').getAttribute('data-status')) === 'next' && (await page.getByTestId('retake-note').count()) === 1 && (await page.getByTestId('start-lesson').count()) === 1);
check(
  'the index reads "Retake · up next", the marker is amber, the card says the emblem and pin come back with the retake, and the character no longer wears the Week 1 pin or watch',
  (await page.getByTestId('index-status-1').innerText()) === 'Retake · up next' &&
    (await page.getByTestId('hotspot-1').getAttribute('data-flag')) === 'retake' &&
    (await page.getByTestId('retake-note').innerText()).includes('emblem comes back, with its pin') &&
    (await page.locator('svg[data-stage]').count()) > 0 &&
    (await page.locator('[data-part="pin"][data-week="1"], [data-part="watch"]').count()) === 0,
);
await page.screenshot({ path: `${OUT}/09-retake.png` });
await holdTestId(page, 'end-session');
await page.getByTestId('running-session').waitFor({ state: 'detached' });

// ---------- Clean up: delete the runs that no longer count (Admin → History & corrections) ----------
await openAdmin(page, 'history');
await page.getByTestId('history-team').filter({ hasText: 'Team Harbor' }).click();
await page.getByTestId('run-cleanup').waitFor();
await wait(600);
const runsBefore = await getJson<TeamHistory>('/api/teams/1/history');
const removableIds = runsBefore.attempts.filter((a) => a.removable).map((a) => a.id);
check(
  'the clean-up card counts the practice and abandoned runs, keeps the retaken run until its new run is done, and asks for a download first',
  removableIds.length === 2 &&
    runsBefore.attempts.every((a) => a.removable === (a.status === 'abandoned')) &&
    (await page.getByTestId('cleanup-download-first').count()) === 1 &&
    (await page.getByTestId('delete-all-runs').count()) === 0 &&
    (await page.getByTestId('delete-run').count()) === 0,
  `${removableIds.length}: ${runsBefore.attempts.map((a) => `${a.week}/${a.kind}/${a.status}/${a.removable}`).join(' ')}`,
);
await page.getByTestId('cleanup-download').click();
await page.getByTestId('admin-panel-data').waitFor();
await Promise.all([page.waitForEvent('download'), page.getByTestId('download-export').click()]);
await wait(800);
await openAdmin(page, 'history');
await page.getByTestId('history-team').filter({ hasText: 'Team Harbor' }).click();
await page.getByTestId('delete-all-runs').waitFor({ timeout: 5000 });
check('after the download each of those runs can be deleted (hold), and all at once', (await page.getByTestId('delete-run').count()) === 2);
const totalsBefore = (await state()).teams.find((t) => t.id === 1)!.progress!;
{
  const first = page.getByTestId('delete-run').first();
  await first.scrollIntoViewIfNeeded();
  const b = (await first.boundingBox())!;
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await wait(1000);
  await page.mouse.up();
}
await page.getByTestId('cleanup-message').waitFor();
await wait(600);
check('one run deleted', (await page.getByTestId('cleanup-message').innerText()).includes('Deleted 1 run') && (await page.getByTestId('delete-run').count()) === 1);
await holdTestId(page, 'delete-all-runs');
await wait(1000);
const runsAfter = await getJson<TeamHistory>('/api/teams/1/history');
const totalsAfter = (await state()).teams.find((t) => t.id === 1)!.progress!;
check(
  'the rest goes in one hold; the history lists only runs that count or wait, and the team’s totals are unchanged',
  runsAfter.attempts.length === runsBefore.attempts.length - 2 &&
    !runsAfter.attempts.some((a) => removableIds.includes(a.id)) &&
    JSON.stringify(totalsAfter) === JSON.stringify(totalsBefore) &&
    (await page.getByTestId('run-cleanup').innerText()).includes('No runs to delete'),
  JSON.stringify({ before: totalsBefore.xp, after: totalsAfter.xp }),
);
await closeAdmin(page);

// ---------- One facilitator tab owns the audience link; the waiting card ----------
const tab2 = await context.newPage();
watch(tab2, 'second tab');
await tab2.goto(BASE);
await tab2.getByTestId('facilitator-mode').waitFor();
await tab2.getByTestId('audience-elsewhere').waitFor({ timeout: 5000 });
check('a second facilitator tab leaves the audience window to the first', (await tab2.getByTestId('go-audience').count()) === 0);
const [aud2] = await Promise.all([context.waitForEvent('page'), page.getByTestId('go-audience').click()]);
watch(aud2, 'audience');
await aud2.locator('[data-testid="audience-view"][data-connected="true"]').waitFor({ timeout: 8000 });
await page.close();
await tab2.getByTestId('audience-status').waitFor({ timeout: 10000 });
check('when the first tab closes, the second takes over the audience window', (await aud2.getByTestId('audience-view').getAttribute('data-connected')) === 'true');
await tab2.close();
await aud2.getByTestId('audience-waiting').waitFor({ timeout: 10000 });
check('with no facilitator window left, the audience window shows the waiting card', (await aud2.getByTestId('audience-waiting').innerText()).includes('facilitator window was closed'));

check('no console errors', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '));
const expected = [
  'facilitator PUT /api/auth/presenter 400', // same as the facilitator passphrase
  'facilitator POST /api/auth/passphrase 401', // wrong current passphrase
  'presenter GET /api/export 403',
  'presenter GET /api/backups 403',
  'presenter GET /api/results 403',
  'presenter GET /api/state 401', // signed out after the presenter sign-in was turned off
  'presenter POST /api/auth/login 401', // the old presenter passphrase
  'facilitator POST /api/auth/reset 401', // wrong setup code
  'facilitator POST /api/teams/1/attempts 409', // no lesson in a session opened for corrections
];
const unexpected = httpErrors.filter((e) => !expected.includes(e));
check('no unexpected failed requests', unexpected.length === 0, unexpected.slice(0, 5).join(', '));
await browser.close();
console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
