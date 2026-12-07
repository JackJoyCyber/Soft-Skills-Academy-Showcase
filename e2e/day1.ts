// Browser walkthrough of the Day 1 build against a running local server with a fresh database.
// Usage: npx tsx e2e/day1.ts [baseUrl] [screenshotDir]   (CHROME_PATH overrides the Chrome location)
import { chromium, type Page } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import { holdTestId } from './hold';
import { closeAdmin, openAdmin } from './admin';

const BASE = process.argv[2] ?? 'http://127.0.0.1:47800';
const OUT = process.argv[3] ?? 'test-results/day1';
const SETUP_CODE = process.env.SETUP_CODE ?? 'local-setup-code';
const PASS = 'a quiet harbor at seven';
mkdirSync(OUT, { recursive: true });

let failures = 0;
function check(name: string, ok: boolean, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
  if (!ok) failures++;
}
const shot = (page: Page, name: string) => page.screenshot({ path: `${OUT}/${name}.png` });
const front = (page: Page) => page.locator('[data-front="true"]').getAttribute('data-testid');

const CHROME =
  process.env.CHROME_PATH ??
  (process.platform === 'darwin'
    ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
    : process.platform === 'win32'
      ? 'C:/Program Files/Google/Chrome/Application/chrome.exe'
      : '/usr/bin/google-chrome');
const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
const context = await browser.newContext({ viewport: { width: 1600, height: 900 } });
const page = await context.newPage();
const consoleErrors: string[] = [];
// The browser also logs every refused request; those are checked separately below.
page.on('console', (m) => m.type() === 'error' && !m.text().startsWith('Failed to load resource') && consoleErrors.push(m.text()));
const httpErrors: string[] = [];
page.on('response', (r) => r.status() >= 400 && httpErrors.push(`${r.request().method()} ${new URL(r.url()).pathname} ${r.status()}`));
page.on('pageerror', (e) => consoleErrors.push(e.message));

// 1. First-time setup
await page.goto(BASE);
await page.getByTestId('auth-form').waitFor();
check('setup screen shown on a fresh database', await page.getByText('First-time setup').isVisible());
await shot(page, '01-setup');
await page.getByLabel('Setup code').fill('wrong-code');
await page.getByLabel('New passphrase').fill(PASS);
await page.getByLabel('Confirm passphrase').fill(PASS);
await page.getByTestId('auth-submit').click();
await page.getByRole('alert').waitFor();
check('wrong setup code refused', (await page.getByRole('alert').textContent())?.includes('not correct') ?? false);
await page.getByLabel('Setup code').fill(SETUP_CODE);
await page.getByTestId('auth-submit').click();
await page.getByTestId('facilitator-mode').waitFor();
check('setup signs the facilitator in', true);
await page.waitForTimeout(900);
await shot(page, '02-facilitator-home');

// 2. Carousel
check('ring starts on Team Harbor', (await front(page)) === 'carousel-item-1');
await page.keyboard.press('ArrowRight');
await page.waitForTimeout(900);
check('right arrow turns ring to Team Summit', (await front(page)) === 'carousel-item-2', (await front(page)) ?? '');
check('details follow the front character', (await page.getByTestId('team-details').getAttribute('data-team-id')) === '2');
await page.keyboard.press('ArrowLeft');
await page.keyboard.press('ArrowLeft');
await page.waitForTimeout(1000);
check('ring wraps around to Team Comet', (await front(page)) === 'carousel-item-5', (await front(page)) ?? '');
await page.getByTestId('carousel-item-3').getByRole('button').click();
await page.waitForTimeout(1100);
check('clicking a side character brings it to the front', (await front(page)) === 'carousel-item-3', (await front(page)) ?? '');
await shot(page, '03-carousel-team-ember');

// Drag to turn
const stage = await page.getByTestId('carousel').boundingBox();
if (stage) {
  await page.mouse.move(stage.x + stage.width * 0.45, stage.y + stage.height * 0.6);
  await page.mouse.down();
  await page.mouse.move(stage.x + stage.width * 0.2, stage.y + stage.height * 0.6, { steps: 12 });
  await page.mouse.up();
  await page.waitForTimeout(1100);
  check('dragging turns the ring', (await front(page)) !== 'carousel-item-3', (await front(page)) ?? '');
}

// Last selected team survives a reload
const beforeReload = await front(page);
await page.reload();
await page.getByTestId('facilitator-mode').waitFor();
await page.waitForTimeout(600);
check('last selected team restored after reload', (await front(page)) === beforeReload, `${beforeReload} -> ${await front(page)}`);

// 3. Identity editor (saved through the write queue)
await page.keyboard.press('Home');
for (let i = 0; i < 5 && (await front(page)) !== 'carousel-item-1'; i++) {
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(700);
}
await openAdmin(page, 'teams');
await page.getByTestId('edit-character-name').fill('Avery Test');
await page.getByRole('button', { name: 'Rose' }).click();
await page.getByTestId('save-identity').click();
await page.getByText('Saved.').waitFor();
await closeAdmin(page);
await page.waitForTimeout(500);
check('identity saved and shown on the stage', await page.getByTestId('team-details').getByText('Avery Test').isVisible());
await page.reload();
await page.getByTestId('facilitator-mode').waitFor();
check('identity persists after reload', await page.getByTestId('team-details').getByText('Avery Test').isVisible());
await openAdmin(page, 'teams');
await page.getByTestId('edit-character-name').fill('Avery');
await page.getByRole('button', { name: 'Teal' }).click();
await page.getByTestId('save-identity').click();
await page.getByText('Saved.').waitFor();

// 4. Offline save: the change waits, then goes through when the connection returns
await page.getByTestId('edit-team-name').fill('Team Harbor East');
await context.setOffline(true);
await page.getByTestId('save-identity').click();
await page.waitForTimeout(800);
const offlineStatus = await page.getByTestId('save-indicator').first().getAttribute('data-status');
check('save indicator shows offline while disconnected', offlineStatus === 'offline', offlineStatus ?? '');
await shot(page, '04-offline-pending');
await context.setOffline(false);
await page.getByText('Saved.').waitFor({ timeout: 20000 });
check('queued change saved after reconnecting', (await page.getByTestId('save-indicator').first().getAttribute('data-status')) === 'saved');
await page.getByTestId('edit-team-name').fill('Team Harbor');
await page.getByTestId('save-identity').click();
await page.getByText('Saved.').waitFor();
await closeAdmin(page);

// 5. Start a session for Team Grove (hold to confirm)
await page.getByRole('radiogroup', { name: 'Team for this session' }).getByText('Team Grove').click();
check('team chosen for the session', await page.getByRole('radio', { name: /Team Grove/ }).isChecked());
const hold = page.getByRole('button', { name: /start session/i });
await hold.click({ delay: 50 }); // a quick click must not start it
await page.waitForTimeout(300);
check('quick click does not start a session', (await page.getByTestId('running-session').count()) === 0);
const hb = await hold.boundingBox();
if (hb) {
  await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(1000);
  await page.mouse.up();
}
await page.getByTestId('running-session').waitFor();
await page.waitForTimeout(1100);
check('session started for Team Grove', (await page.getByTestId('running-session').textContent())?.includes('Team Grove') ?? false);
check('ring moved to the session team', (await front(page)) === 'carousel-item-4', (await front(page)) ?? '');
await page.keyboard.press('ArrowRight');
await page.waitForTimeout(700);
check('ring stays locked during the session', (await front(page)) === 'carousel-item-4');
await openAdmin(page, 'teams');
check('identity editor locked during session', await page.getByTestId('edit-team-name').isDisabled());
await closeAdmin(page);
check('other teams marked not in session', (await page.getByText("Not in today's session").count()) === 4);
await shot(page, '05-session-running');

// Server refuses another team's details during the session
const other = await page.evaluate(async () => (await fetch('/api/teams/2')).status);
check('server refuses another team during the session', other === 403, String(other));
const stateOthers = await page.evaluate(async () => {
  const s = await (await fetch('/api/state')).json();
  return s.teams.filter((t: { progress: unknown; id: number }) => t.id !== 4 && t.progress !== null).length;
});
check('state carries no progress for other teams', stateOthers === 0, String(stateOthers));

// 6. Presentation mode
await page.getByTestId('go-presentation').click();
await page.getByTestId('presentation-mode').waitFor();
await page.waitForTimeout(600);
check('presentation hides facilitator panel', (await page.getByTestId('facilitator-panel').count()) === 0);
check('operator pill visible', await page.getByTestId('operator-pill').isVisible());
await shot(page, '06-presentation');
await page.keyboard.press('h');
check('H hides the operator pill', (await page.getByTestId('operator-pill').count()) === 0);
await shot(page, '07-presentation-clean');
await page.keyboard.press('h');
await page.keyboard.press('Control+Shift+F');
await page.getByRole('dialog').waitFor();
await page.keyboard.press('Enter'); // default is Stay
await page.waitForTimeout(300);
check('Ctrl+Shift+F then Enter stays in Presentation', (await page.getByTestId('presentation-mode').count()) === 1);
await page.reload();
await page.getByTestId('presentation-mode').waitFor();
check('mode survives a reload', true);
await page.getByTestId('pill-facilitator').click();
await page.getByTestId('go-facilitator').click();
await page.getByTestId('facilitator-mode').waitFor();

// 7. Ending the session is a press-and-hold (no passphrase); a click does nothing
await page.getByTestId('end-session').click();
await page.waitForTimeout(400);
check('a click does not end the session', (await page.getByTestId('running-session').count()) === 1);
await holdTestId(page, 'end-session');
await page.getByRole('radiogroup', { name: 'Team for this session' }).waitFor();
check('holding End session ends it', (await page.getByTestId('running-session').count()) === 0);

// 8. Sign out and back in
await page.getByRole('button', { name: 'Sign out' }).click();
await page.getByTestId('auth-form').waitFor();
await page.getByTestId('passphrase').fill(PASS);
await page.getByTestId('auth-submit').click();
await page.getByTestId('facilitator-mode').waitFor();
check('sign out and sign back in', true);

// 9. Smaller laptop window and reduced motion
await page.setViewportSize({ width: 1280, height: 720 });
await page.waitForTimeout(500);
await shot(page, '08-facilitator-1280');

check('no console errors', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '));
// Only the refusals this walkthrough provokes on purpose.
const expected = new Set([
  'POST /api/auth/setup 401', // wrong setup code
  'GET /api/teams/2 403', // other team during a session
  'POST /api/session/end 401', // wrong passphrase
  'GET /api/state 401', // first load after setup check / sign-out
]);
const unexpected = httpErrors.filter((e) => !expected.has(e));
check('no unexpected failed requests', unexpected.length === 0, [...new Set(httpErrors)].join(', '));
await browser.close();
console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
