// Browser walkthrough of the Day 3 build: Week 1 played end to end in Presentation Mode, with
// selection, hold-to-lock, the 5-second undo, guarded navigation, the facilitator-controlled
// reveal, exploration, scenario variants, reactions, resume after a refresh, a dropped connection
// with no duplicates, completion, the private facilitator notes and the Facilitator Guide.
// Every presentation step is scanned for private text. Needs a running server and a database
// where team 1 (Team Harbor) has not played Week 1 (run after day1.ts and day2.ts on a fresh one).
// Usage: npx tsx e2e/day3.ts [baseUrl] [screenshotDir]   (CHROME_PATH overrides the Chrome location)
import { chromium, type Page } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import type { Lesson } from '../shared/schema';
import { holdTestId } from './hold';

const BASE = process.argv[2] ?? 'http://127.0.0.1:47800';
const OUT = process.argv[3] ?? 'test-results/day3';
const SETUP_CODE = process.env.SETUP_CODE ?? 'local-setup-code';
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
function watch(page: Page) {
  page.on('console', (m) => m.type() === 'error' && !m.text().startsWith('Failed to load resource') && consoleErrors.push(m.text()));
  page.on('pageerror', (e) => consoleErrors.push(e.message));
  page.on('response', (r) => r.status() >= 400 && httpErrors.push(`${r.request().method()} ${new URL(r.url()).pathname} ${r.status()}`));
}

async function signIn(page: Page) {
  await page.goto(BASE);
  await page.getByTestId('auth-form').or(page.getByTestId('facilitator-mode')).or(page.getByTestId('presentation-mode')).first().waitFor();
  if (await page.getByTestId('auth-form').count()) {
    if (await page.getByText('First-time setup').count()) {
      await page.getByLabel('Setup code').fill(SETUP_CODE);
      await page.getByLabel('New passphrase').fill(PASS);
      await page.getByLabel('Confirm passphrase').fill(PASS);
    } else {
      await page.getByTestId('passphrase').fill(PASS);
    }
    await page.getByTestId('auth-submit').click();
  }
  await page.getByTestId('facilitator-mode').or(page.getByTestId('presentation-mode')).first().waitFor();
}

async function holdButton(page: Page, name: RegExp) {
  const b = await page.getByRole('button', { name }).first().boundingBox();
  if (!b) throw new Error(`no button ${name}`);
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(1000);
  await page.mouse.up();
}
async function holdKey(page: Page, key: string) {
  await page.keyboard.down(key);
  await page.waitForTimeout(1000);
  await page.keyboard.up(key);
  await page.waitForTimeout(250);
}
const step = (page: Page) => page.getByTestId('lesson').getAttribute('data-step');
async function press(page: Page, key: string) {
  await page.keyboard.press(key);
  await page.waitForTimeout(250);
}
const api = (page: Page, method: string, path: string, body?: unknown) =>
  page.evaluate(
    async ([m, p, b]) => {
      const r = await fetch(p as string, { method: m as string, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined });
      return { status: r.status, body: await r.json().catch(() => null) };
    },
    [method, path, body] as const,
  );

// ---------- Setup: Facilitator Mode, no session ----------
const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
const page = await ctx.newPage();
watch(page);
await signIn(page);
await page.evaluate(() => {
  sessionStorage.setItem('ssa-mode', 'facilitator');
  sessionStorage.setItem('ssa-screen', 'home');
  localStorage.setItem('ssa-last-team', '1');
});
await page.reload();
await page.getByTestId('facilitator-mode').waitFor();
if (await page.getByTestId('running-session').count()) {
  await holdTestId(page, 'end-session');
  await page.getByRole('radiogroup', { name: 'Team for this session' }).waitFor();
}

const lessonRes = await api(page, 'GET', '/api/lessons/1');
const lesson = (lessonRes.body as { lesson: Lesson; fingerprint: string }).lesson;
const fingerprint = (lessonRes.body as { fingerprint: string }).fingerprint;
check('Week 1 lesson is served to the signed-in facilitator', lessonRes.status === 200 && lesson.title === 'The Saturday Scramble');
// Every piece of text that must never reach the presentation stage.
const fill = (s: string) => s.replace(/\[Name\]/g, 'Avery');
const PRIVATE = [
  lesson.teachingNotes,
  ...lesson.decisions.flatMap((d) => [...d.facilitatorPrompts, d.debriefGuidance, ...d.choices.flatMap((c) => [c.rationale, c.workplaceExample])]),
].map(fill);
const leaks: string[] = [];
async function scanStage(p: Page, where: string) {
  const text = (await p.getByTestId('stage').innerText()).replace(/[“”]/g, '"').replace(/[‘’]/g, "'");
  for (const s of PRIVATE) if (text.includes(s.slice(0, 60))) leaks.push(`${where}: ${s.slice(0, 50)}…`);
}

await page.getByTestId('nav-office').click();
await page.getByTestId('office').waitFor();
await press(page, '1');
await page.waitForTimeout(900);
check('without a session, Week 1 asks for a session instead of starting', (await page.getByTestId('start-lesson').count()) === 0 && (await page.getByTestId('destination-card').innerText()).includes('Start a session for Team Harbor'));
check('Week 1 is open in the office; Week 2 waits for it (locked)', (await page.getByTestId('hotspot-1').getAttribute('data-status')) !== 'soon' && (await page.getByTestId('hotspot-2').getAttribute('data-status')) === 'locked');

// ---------- Start a session and the lesson ----------
await page.getByRole('radiogroup', { name: 'Team for this session' }).getByText('Team Harbor').click();
await holdButton(page, /start session/i);
await page.getByTestId('running-session').waitFor();
await page.waitForTimeout(800);
await page.getByTestId('nav-office').click();
await page.getByTestId('office').waitFor();
await press(page, '1');
await page.getByTestId('start-lesson').waitFor();
await page.getByTestId('start-lesson').click();
await page.getByTestId('lesson').waitFor();
check('Start lesson opens the title screen', (await step(page)) === 'intro');
check('the facilitator panel shows the lesson and its step', (await page.getByTestId('panel-step').innerText()).includes('Step 1 of 14'));
check('Facilitator Mode shows the timing plan privately', (await page.getByTestId('private-notes').innerText()).toLowerCase().includes('timing plan'));
const panelFingerprint = await page.getByTestId('lesson-panel').innerText();

// ---------- Presentation Mode from here ----------
await page.getByTestId('go-presentation').click();
await page.getByTestId('presentation-mode').waitFor();
await press(page, 'h');
await page.waitForTimeout(500);
await page.screenshot({ path: `${OUT}/01-intro.png` });
await scanStage(page, 'intro');
await press(page, 'ArrowRight');
check('opening scene uses the team character name', (await page.getByTestId('opening-text').innerText()).includes('Avery unlocks the studio'));
await scanStage(page, 'opening');
await page.screenshot({ path: `${OUT}/02-opening.png` });
await press(page, 'ArrowRight');
check('Decision 1 shows the scenario and four choices', (await step(page)) === 'd1:present' && (await page.locator('[data-testid^="choice-"]').count()) === 4);
await press(page, 'ArrowRight');
check('Next is blocked until the decision is locked in', (await step(page)) === 'd1:present');
await press(page, '1');
check('number keys select a choice (nothing is recorded yet)', (await page.getByTestId('lesson-present').getAttribute('data-selected')) === 'A');
const before = await api(page, 'GET', '/api/teams/1/lesson');
check('selection alone records no decision', (before.body as { decisions: unknown[] }).decisions.length === 0);
await press(page, 't');
await page.waitForTimeout(1200);
check('the discussion timer runs on screen', (await page.getByTestId('timer').count()) === 1);
await press(page, 't');
await scanStage(page, 'd1 present');
await page.keyboard.press('Enter'); // a tap is not a hold
await page.waitForTimeout(300);
check('a short Enter press does not lock in', (await step(page)) === 'd1:present');
await page.keyboard.down('Enter');
await page.waitForTimeout(400);
check('holding Enter shows the hold meter', (await page.getByTestId('hold-meter').count()) === 1);
await page.screenshot({ path: `${OUT}/03-d1-hold-to-lock.png` });
await page.waitForTimeout(600);
await page.keyboard.up('Enter');
await page.waitForTimeout(300);
check('holding Enter locks in and shows what happened', (await step(page)) === 'd1:feedback');
check('undo is offered for 5 seconds', (await page.getByTestId('undo-toast').count()) === 1);
await press(page, 'u');
check('U undoes the lock-in and returns to the choices', (await step(page)) === 'd1:present' && (await page.getByTestId('lesson-present').getAttribute('data-locked')) === 'no');
await page.waitForTimeout(800);
const afterUndo = await api(page, 'GET', '/api/teams/1/lesson');
check('the undone decision is voided on the server', (afterUndo.body as { decisions: unknown[] }).decisions.length === 0);

// Choice C in Decision 1 is the "backfires" answer, which also triggers the Decision 2 variant.
await press(page, '3');
await holdKey(page, 'Enter');
check('lock-in of choice C', (await step(page)) === 'd1:feedback');
const hero = page.getByTestId('lesson-hero');
// The team's own figure (a coworker beside it is drawn too).
const teamFig = page.getByTestId('lesson-team-figure');
check('the character reacts to the choice (concerned, drawn into the face)', (await hero.getAttribute('data-expression')) === 'concerned' && (await teamFig.locator('[data-figure="soft"]').getAttribute('data-expression')) === 'concerned');
check('the character nods when the choice is locked in', (await teamFig.locator('[data-figure="soft"] .char-nod').count()) > 0);
check('a move that is not the strongest makes the character look rough (hair, face, clothes)', (await teamFig.locator('[data-figure="soft"][data-mess="3"] [data-part="rough-hair"]').count()) === 1 && (await teamFig.locator('[data-part="rough-face"]').count()) === 1 && (await teamFig.locator('[data-part="rough-clothes"]').count()) === 1);
await page.emulateMedia({ reducedMotion: 'reduce' });
const motionOff = await hero.evaluate((el) => ['.char-sway', '.char-breathe', '.char-blink', '.char-nod'].every((c) => { const n = el.querySelector(c); return !!n && getComputedStyle(n).animationName === 'none'; }));
await page.emulateMedia({ reducedMotion: 'no-preference' });
check('reduced motion stops blinking, breathing, sway and the nod', motionOff);
check('the reaction line appears in a speech bubble', (await page.getByTestId('reaction-line').innerText()).includes('Marcus rang them'));
check('before the reveal, the strongest move is hidden', (await page.getByTestId('strongest-reveal').count()) === 0 && (await page.getByTestId('lesson-feedback').getAttribute('data-revealed')) === 'no');
await scanStage(page, 'd1 feedback');
await page.screenshot({ path: `${OUT}/04-d1-what-happened.png` });
await press(page, 'ArrowRight');
check('Next is blocked until the facilitator reveals the strongest move', (await step(page)) === 'd1:feedback');
await page.keyboard.press('r');
await page.waitForTimeout(300);
check('a short R press does not reveal', (await page.getByTestId('lesson-feedback').getAttribute('data-revealed')) === 'no');
await holdKey(page, 'r');
check('holding R reveals the strongest move (B)', (await page.getByTestId('strongest-reveal').innerText()).toLowerCase().includes('choice b') && (await page.getByTestId('why-another').count()) === 1);
check('the character reacts at the reveal (a thoughtful tilt for a choice that backfired)', (await teamFig.locator('[data-figure="soft"] .char-ponder').count()) > 0);
await scanStage(page, 'd1 revealed');
await page.screenshot({ path: `${OUT}/05-d1-strongest-revealed.png` });
await press(page, 'e');
check('E explores another choice, marked as not recorded', (await page.getByTestId('lesson-feedback').getAttribute('data-exploring')) === 'A' && (await page.getByTestId('phase-chip').innerText()).includes('not recorded'));
await press(page, '2');
check('number keys explore a specific choice', (await page.getByTestId('lesson-feedback').getAttribute('data-exploring')) === 'B' && (await hero.getAttribute('data-expression')) === 'pleased');
await scanStage(page, 'd1 explore');
await page.screenshot({ path: `${OUT}/06-d1-explore.png` });
await press(page, 'Escape');
check('Esc leaves exploration', (await page.getByTestId('lesson-feedback').getAttribute('data-exploring')) === '');
await press(page, 'ArrowRight');
check('debrief prompt', (await page.getByTestId('debrief-prompt').innerText()).startsWith('What made the strongest option strong'));
await scanStage(page, 'd1 debrief');
await press(page, 'ArrowRight');

// ---------- Decision 2: variant, coworker, resume after refresh ----------
check('Decision 2 shows the variant for an earlier C', (await page.getByTestId('variant').innerText()).includes('emailed again'));
check('Marcus appears in Decision 2', (await page.getByTestId('lesson-coworker').innerText()).includes('Marcus'));
await press(page, '4');
await scanStage(page, 'd2 present');
await page.screenshot({ path: `${OUT}/07-d2-variant.png` });
await holdKey(page, 'Enter');
await page.waitForTimeout(300);
check('the strongest move (D) shows straight away, with no reveal to hold', (await page.getByTestId('lesson-feedback').getAttribute('data-revealed')) === 'yes' && (await page.getByTestId('strongest-reveal').innerText()).toLowerCase().includes('you found the strongest move'));
check('…and the character cheers', (await teamFig.locator('[data-figure="soft"] .char-cheer').count()) > 0);
check('the next strongest move takes the stressed look away, but the character still looks a step behind', (await teamFig.locator('[data-figure="soft"]').getAttribute('data-mess')) === '1' && (await teamFig.locator('[data-part="stress"]').count()) === 0 && (await teamFig.locator('[data-part="frazzle"]').count()) === 0 && (await teamFig.locator('[data-part="rough-hair"]').count()) === 1);
await press(page, '1');
await page.waitForTimeout(600);
await page.reload();
await page.getByTestId('lesson').waitFor();
await page.waitForTimeout(800);
check('a refresh resumes at the exact step, in Presentation Mode', (await step(page)) === 'd2:feedback' && (await page.getByTestId('presentation-mode').count()) === 1);
check('the reveal and exploration survive the refresh', (await page.getByTestId('lesson-feedback').getAttribute('data-revealed')) === 'yes' && (await page.getByTestId('lesson-feedback').getAttribute('data-exploring')) === 'A');
await press(page, 'h');
await press(page, 'Escape');
await press(page, 'ArrowRight');
await press(page, 'ArrowRight');
check('Back never undoes a locked decision', await (async () => {
  await press(page, 'ArrowLeft');
  await press(page, 'ArrowLeft');
  const ok = (await step(page)) === 'd2:feedback';
  await press(page, 'ArrowLeft');
  const locked = (await page.getByTestId('lesson-present').getAttribute('data-locked')) === 'yes';
  await press(page, 'ArrowRight');
  await press(page, 'ArrowRight');
  await press(page, 'ArrowRight');
  return ok && locked;
})());

// ---------- Decision 3 with the connection cut ----------
check('Decision 3 is on screen', (await step(page)) === 'd3:present');
await press(page, 'h'); // show the operator pill, which carries the save indicator
await ctx.setOffline(true);
await press(page, '3');
await holdKey(page, 'Enter');
await holdKey(page, 'r');
await page.waitForTimeout(500);
check('two strongest moves in a row put the character back on pace (tidy again)', (await teamFig.locator('[data-figure="soft"]').getAttribute('data-rough')) === null);
check('offline: the lesson keeps going and the save indicator says so', (await step(page)) === 'd3:feedback' && (await page.getByTestId('save-indicator').first().getAttribute('data-status')) === 'offline');
await press(page, 'ArrowRight');
await press(page, 'ArrowRight');
await ctx.setOffline(false);
await page.evaluate(() => window.dispatchEvent(new Event('online')));
await page.waitForFunction(() => document.querySelector('[data-testid="save-indicator"]')?.getAttribute('data-status') === 'saved', null, { timeout: 20000 });
await press(page, 'h');
const synced = await api(page, 'GET', '/api/teams/1/lesson');
const decisions = (synced.body as { decisions: { decisionKey: string; choiceKey: string }[]; attempt: { progress: { step: string } } }).decisions;
check('after reconnecting, everything synced with no duplicates', decisions.map((d) => d.decisionKey + d.choiceKey).join() === 'd1C,d2D,d3C', JSON.stringify(decisions));
check('the saved step matches the screen', (synced.body as { attempt: { progress: { step: string } } }).attempt.progress.step === (await step(page)));

// ---------- Reflection, takeaway, completion ----------
check('reflection', (await step(page)) === 'reflection');
await scanStage(page, 'reflection');
await press(page, 'ArrowRight');
check('takeaway shows the headline', (await page.getByTestId('takeaway-headline').innerText()).startsWith('Sort by deadline and impact'));
await scanStage(page, 'takeaway');
await page.screenshot({ path: `${OUT}/08-takeaway.png` });
await press(page, 'ArrowRight');
check('Next on the takeaway waits for completion', (await step(page)) === 'takeaway');
await holdKey(page, 'Enter');
check('holding Enter completes the lesson and shows the summary', (await step(page)) === 'summary');
// d1 C backfires 0 + d2 D strongest 30 + d3 C strongest 30 + 20 completion + 30 for the missed step
// won back by two strongest moves in a row
await page.waitForFunction(() => document.querySelector('[data-testid="proposed-xp"]')?.textContent?.includes('+110'), undefined, { timeout: 5000 }).catch(() => {});
check('summary proposes 110 XP, pending approval', (await page.getByTestId('proposed-xp').innerText()).includes('+110 XP') && (await page.getByTestId('approval-chip').innerText()).includes('Waiting'));
check('…including the step won back by a streak after the miss', (await page.getByTestId('recovery-row').innerText()).includes('+30 XP'));
await scanStage(page, 'summary');
await page.screenshot({ path: `${OUT}/09-summary.png` });
await page.waitForTimeout(800);
const team = await api(page, 'GET', '/api/teams/1');
check('the server records the completed lesson (XP waits for approval)', (team.body as { team: { progress: { lessonsCompleted: number; xp: number } } }).team.progress.lessonsCompleted === 1 && (team.body as { team: { progress: { xp: number } } }).team.progress.xp === 0);
check('no private facilitator text appeared on the stage at any step', leaks.length === 0, leaks.join(' | '));

// ---------- Facilitator Mode: notes and the Facilitator Guide ----------
await page.keyboard.press('Control+Shift+F');
await page.getByTestId('go-facilitator').click();
await page.getByTestId('facilitator-mode').waitFor();
await page.getByTestId('panel-back').click();
await page.getByTestId('panel-back').click();
await page.getByTestId('panel-back').click();
await page.waitForTimeout(400);
check('Facilitator Mode shows the debrief guidance privately', (await step(page)) === 'd3:debrief' && (await page.getByTestId('private-notes').innerText()).includes('warning early is what makes you dependable'));
await page.getByTestId('panel-back').click();
await page.waitForTimeout(300);
check('Facilitator Mode shows the rationale and workplace example for the chosen answer', (await page.getByTestId('private-notes').innerText()).includes('Workplace example'));
await page.screenshot({ path: `${OUT}/10-facilitator-notes.png` });
const [guide] = await Promise.all([ctx.waitForEvent('page'), page.getByTestId('open-guide').click()]);
watch(guide);
await guide.getByTestId('guide').waitFor();
const guideText = (await guide.getByTestId('guide').innerText()).replace(/[“”]/g, '"').replace(/[‘’]/g, "'");
check('the guide lists every choice with rationale, workplace example and debrief guidance', lesson.decisions.every((d) => guideText.includes(d.debriefGuidance.slice(0, 40)) && d.choices.every((c) => guideText.includes(c.rationale.slice(0, 40)) && guideText.includes(c.workplaceExample.slice(0, 40)))));
check('the guide has the answer key', (await guide.getByTestId('answer-key').innerText()).includes('Strongest move'));
check('the guide footer matches the version Facilitator Mode shows', (await guide.getByTestId('guide-footer').innerText()).includes(fingerprint) && panelFingerprint.includes(fingerprint));
await guide.setViewportSize({ width: 390, height: 844 });
await guide.waitForTimeout(300);
check('the guide fits a phone screen without sideways scrolling', await guide.evaluate(() => document.querySelector('.guide-root')!.scrollWidth <= 390));
await guide.screenshot({ path: `${OUT}/11-guide-phone.png` });
await guide.setViewportSize({ width: 1000, height: 1400 });
await guide.pdf({ path: `${OUT}/guide-week-1.pdf`, format: 'Letter', printBackground: true }).catch(() => undefined);
await guide.close();

// ---------- Office, ring and session separation ----------
await page.getByTestId('nav-office').click();
await page.getByTestId('office').waitFor();
await page.waitForTimeout(600);
check('the office marks Week 1 completed', (await page.getByTestId('hotspot-1').getAttribute('data-status')) === 'completed');
await holdTestId(page, 'end-session');
await page.getByRole('radiogroup', { name: 'Team for this session' }).waitFor();
check('ending the session leaves the lesson screen', (await page.getByTestId('lesson').count()) === 0);
await page.getByRole('radiogroup', { name: 'Team for this session' }).getByText('Team Summit').click();
await holdButton(page, /start session/i);
await page.getByTestId('running-session').waitFor();
const blocked = await api(page, 'GET', '/api/teams/1/lesson');
check("during Team Summit's session, Team Harbor's lesson is refused", blocked.status === 403);
await page.getByTestId('nav-office').click();
await page.getByTestId('office').waitFor();
await press(page, '1');
check('Team Summit can start its own Week 1', (await page.getByTestId('start-lesson').count()) === 1);
await holdTestId(page, 'end-session');
await page.getByRole('radiogroup', { name: 'Team for this session' }).waitFor();

check('no console errors', consoleErrors.length === 0, consoleErrors.join(' | '));
const unexpected = httpErrors.filter((e) => !e.endsWith('/api/teams/1/lesson 403'));
check('no unexpected HTTP errors', unexpected.length === 0, unexpected.join(' | '));
await browser.close();
console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
