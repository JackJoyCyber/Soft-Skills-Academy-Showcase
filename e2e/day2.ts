// Browser walkthrough of the Day 2 build: isometric office, coming-soon destinations, presentation
// controls, session scoping in the office, and the Gate B style frame. Runs against a running local
// server; works on a fresh database (does first-time setup) or one where Day 1 already ran.
// Usage: npx tsx e2e/day2.ts [baseUrl] [screenshotDir]   (CHROME_PATH overrides the Chrome location)
import { chromium, type Page } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import { holdTestId } from './hold';

const BASE = process.argv[2] ?? 'http://127.0.0.1:47800';
const OUT = process.argv[3] ?? 'test-results/day2';
const SETUP_CODE = process.env.SETUP_CODE ?? 'local-setup-code';
const PASS = 'a quiet harbor at seven';
mkdirSync(OUT, { recursive: true });

let failures = 0;
function check(name: string, ok: boolean, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
  if (!ok) failures++;
}
const CHROME = process.env.CHROME_PATH ?? '/usr/bin/google-chrome';
const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });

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

async function hold(page: Page, name: RegExp) {
  const b = await page.getByRole('button', { name }).boundingBox();
  if (!b) throw new Error(`no button ${name}`);
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(1000);
  await page.mouse.up();
}

const focusOf = (page: Page) => page.getByTestId('office-camera').getAttribute('data-focus');
const cardWeek = async (page: Page) => ((await page.getByTestId('destination-card').count()) ? await page.getByTestId('destination-card').getAttribute('data-week') : null);

// ---------- Facilitator walkthrough ----------
const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 } });
const page = await ctx.newPage();
watch(page);
await signIn(page);
await page.evaluate(() => sessionStorage.setItem('ssa-mode', 'facilitator'));
await page.reload();
await page.getByTestId('facilitator-mode').waitFor();

// End any session left over from an earlier run.
if (await page.getByTestId('running-session').count()) {
  await holdTestId(page, 'end-session');
  await page.getByRole('radiogroup', { name: 'Team for this session' }).waitFor();
}

// 1. Office opens from the ring and from the panel
await page.getByTestId('carousel-item-1').getByRole('button').click(); // front character
await page.waitForTimeout(400);
if ((await page.getByTestId('office').count()) === 0) {
  await page.waitForTimeout(900);
  await page.locator('[data-front="true"]').getByRole('button').click();
}
await page.getByTestId('office').waitFor();
check('clicking the front character opens the office', true);
await page.getByTestId('nav-home').click();
await page.getByTestId('carousel').waitFor();
await page.getByTestId('nav-office').click();
await page.getByTestId('office').waitFor();
await page.waitForTimeout(700);
const teamId = await page.getByTestId('office').getAttribute('data-team-id');
const title = (await page.getByTestId('office-title').textContent()) ?? '';
check('office belongs to the selected team', !!teamId && title.endsWith("'s office"), title);
check('eight destinations on the map', (await page.locator('[data-testid^="hotspot-"]').count()) === 8);
check('week index lists all eight weeks', (await page.locator('[data-testid^="index-week-"]').count()) === 8);
const statuses = await page.locator('[data-testid^="hotspot-"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-status')));
// Week 1 is next; every later week waits for it in order (or shows as coming soon while it has no published lesson).
check('Week 1 is open, Week 2 waits for it, later weeks wait in order or show as coming soon', statuses[0] === 'next' && statuses[1] === 'locked' && statuses.slice(2).every((s) => s === 'locked' || s === 'soon'), statuses.join(','));
check('team character stands in the office', (await page.getByTestId('office-figure-team').count()) === 1);
check(
  'coworkers drawn (no silhouettes) until their art arrives',
  (await page.locator('[data-testid^="office-figure-"] [data-art="silhouette"]').count()) === 0 &&
    (await page.locator('[data-testid^="office-figure-"]:not([data-testid="office-figure-team"]) [data-art="placeholder"] svg[data-figure="soft"]').count()) === 3,
);
check('team character uses the placeholder until its art arrives', (await page.getByTestId('office-figure-team').locator('[data-art="placeholder"]').count()) === 1);
await page.screenshot({ path: `${OUT}/01-facilitator-office.png` });

// 2. Hover links the map and the index
await page.getByTestId('hotspot-6').hover();
await page.waitForTimeout(300);
check('hovering a destination shows its name', (await page.getByTestId('hotspot-label').textContent())?.includes('Conflict Management') ?? false);
const rugHighlighted = await page.getByTestId('rug-meeting').getAttribute('stroke-width');
check('hovering a destination highlights its zone', rugHighlighted === '4', rugHighlighted ?? '');
await page.mouse.move(5, 5);

// 3. Choosing a destination zooms the camera and opens its card
await page.getByTestId('hotspot-3').click();
await page.getByTestId('destination-card').waitFor();
await page.waitForTimeout(950);
check('clicking a destination zooms in on it', (await focusOf(page)) === 'board');
check('destination card shows the week', (await cardWeek(page)) === '3');
check(
  'Week 3 card matches its status (coming-soon placeholder only without a published lesson)',
  (await page.getByTestId('coming-soon').isVisible()) === (statuses[2] === 'soon'),
  statuses[2] ?? '',
);
check('card names the ability to earn', (await page.getByTestId('destination-card').textContent())?.includes('Strategist') ?? false);
await page.screenshot({ path: `${OUT}/02-facilitator-week3.png` });

await page.keyboard.press('ArrowRight');
await page.waitForTimeout(200);
check('right arrow moves to the next destination', (await cardWeek(page)) === '4');
await page.keyboard.press('8');
await page.waitForTimeout(200);
check('number key jumps to a week', (await cardWeek(page)) === '8' && (await focusOf(page)) === 'stage');
await page.keyboard.press('ArrowRight');
await page.waitForTimeout(200);
check('arrows wrap from Week 8 to Week 1', (await cardWeek(page)) === '1');
check('Week 1 card shows its lesson title', (await page.getByTestId('destination-card').textContent())?.includes('The Saturday Scramble') ?? false);
await page.getByTestId('index-week-2').click();
await page.waitForTimeout(200);
check('week index opens a destination', (await cardWeek(page)) === '2' && (await focusOf(page)) === 'collab');
await page.keyboard.press('Escape');
await page.waitForTimeout(300);
check('Esc zooms back out to the whole office', (await cardWeek(page)) === null && (await focusOf(page)) === '');
await page.keyboard.press('Escape');
await page.getByTestId('carousel').waitFor();
check('second Esc returns to the team ring', (await page.getByTestId('office').count()) === 0);

// 4. Style frame (between sessions only)
await page.getByTestId('nav-styleframe').click();
await page.getByTestId('style-frame').waitFor();
await page.waitForTimeout(1200);
check('style frame 1: Avery plus four accent silhouettes', (await page.locator('[data-testid="style-frame"] [data-art="silhouette"]').count()) === 4);
const averyFront = await page.locator('[data-front="true"]').getAttribute('data-testid');
check('style frame 1: Avery at the front of the ring', averyFront === 'carousel-item-1', averyFront ?? '');
await page.keyboard.press('ArrowRight');
await page.waitForTimeout(1300);
check('style frame 2: office zoomed into Week 1', (await focusOf(page)) === 'desk' && (await cardWeek(page)) === '1');
await page.keyboard.press('ArrowRight');
await page.getByTestId('lesson-frame').waitFor();
check('style frame 3: lesson screen with four choices', (await page.getByTestId('lesson-frame').getByText(/^[ABCD]$/).count()) === 4);
await page.keyboard.press('Escape');
await page.getByTestId('carousel').waitFor();
check('Esc leaves the style frame', true);

// 5. Presentation controls in the office
await page.getByTestId('nav-office').click();
await page.getByTestId('go-presentation').click();
await page.getByTestId('presentation-mode').waitFor();
await page.getByTestId('pill-next').click();
await page.waitForTimeout(200);
check('operator pill steps through destinations', (await cardWeek(page)) === '1');
await page.getByTestId('pill-prev').click();
await page.waitForTimeout(200);
check('operator pill steps backwards with wrap-around', (await cardWeek(page)) === '8');
await page.mouse.move(400, 400);
await page.waitForTimeout(3400);
check('pointer hidden on stage after 3 idle seconds', (await page.getByTestId('presentation-mode').getAttribute('class'))?.includes('cursor-idle') ?? false);
await page.mouse.move(420, 420);
await page.waitForTimeout(100);
check('pointer returns when moved', !((await page.getByTestId('presentation-mode').getAttribute('class')) ?? '').includes('cursor-idle'));
await page.getByTestId('pill-home').click();
await page.getByTestId('carousel').waitFor();
check('operator pill returns to the ring', true);
await page.getByTestId('pill-facilitator').click();
await page.getByTestId('go-facilitator').click();
await page.getByTestId('facilitator-mode').waitFor();

// 6. During a session the office is the session team's only
await page.getByRole('radiogroup', { name: 'Team for this session' }).getByText('Team Ember').click();
await hold(page, /start session/i);
await page.getByTestId('running-session').waitFor();
await page.waitForTimeout(1100);
check('style frame unavailable during a session', await page.getByTestId('nav-styleframe').isDisabled());
await page.getByTestId('nav-office').click();
await page.getByTestId('office').waitFor();
check('office opens for the session team', (await page.getByTestId('office').getAttribute('data-team-id')) === '3');
await page.getByTestId('nav-home').click();
await page.getByTestId('carousel').waitFor();
await page.waitForTimeout(500);
await page.getByTestId('carousel-item-1').getByRole('button').click(); // a side character
await page.waitForTimeout(500);
check('another team cannot be brought forward or opened', (await page.getByTestId('office').count()) === 0 && (await page.locator('[data-front="true"]').getAttribute('data-testid')) === 'carousel-item-3');
await holdTestId(page, 'end-session');
await page.getByRole('radiogroup', { name: 'Team for this session' }).waitFor();
check('session ended', (await page.getByTestId('running-session').count()) === 0);

// ---------- Review screenshots at full stage size (Presentation Mode, controls hidden) ----------
const shots = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 2 });
const sp = await shots.newPage();
watch(sp);
await signIn(sp);
await sp.evaluate(() => {
  sessionStorage.setItem('ssa-mode', 'presentation');
  localStorage.setItem('ssa-last-team', '1');
});
await sp.reload();
await sp.getByTestId('presentation-mode').waitFor();
await sp.keyboard.press('h');
await sp.waitForTimeout(1000);
await sp.screenshot({ path: `${OUT}/10-ring.png` });
await sp.locator('[data-front="true"]').getByRole('button').click();
await sp.getByTestId('office').waitFor();
await sp.mouse.move(1900, 20);
await sp.waitForTimeout(1200);
await sp.screenshot({ path: `${OUT}/11-office.png` });
await sp.keyboard.press('1');
await sp.waitForTimeout(1300);
await sp.screenshot({ path: `${OUT}/12-office-week1.png` });
await sp.keyboard.press('5');
await sp.waitForTimeout(1300);
await sp.screenshot({ path: `${OUT}/13-office-week5.png` });
await sp.keyboard.press('Escape');
await sp.keyboard.press('Escape');
await sp.evaluate(() => {
  sessionStorage.setItem('ssa-mode', 'facilitator');
});
await sp.reload();
await sp.getByTestId('nav-styleframe').click();
await sp.evaluate(() => sessionStorage.setItem('ssa-mode', 'presentation'));
// Switch to presentation without the confirmation (we are leaving Facilitator Mode, which needs none).
await sp.getByTestId('go-presentation').click();
await sp.getByTestId('presentation-mode').waitFor();
await sp.keyboard.press('h');
for (const [i, name] of ['20-styleframe-ring', '21-styleframe-office', '22-styleframe-lesson'].entries()) {
  await sp.keyboard.press(String(i + 1));
  await sp.mouse.move(1900, 20);
  await sp.waitForTimeout(1500);
  await sp.screenshot({ path: `${OUT}/${name}.png` });
}

check('no console errors', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '));
const unexpected = httpErrors.filter((e) => !/POST \/api\/session\/end 401/.test(e));
check('no unexpected failed requests', unexpected.length === 0, unexpected.join(', '));

await browser.close();
console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
