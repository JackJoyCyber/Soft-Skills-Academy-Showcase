// Browser walkthrough of the Academy shell (Stage 1): Academy home → school → course on stage; Soft
// Skills opens today's office unchanged; a course not open yet shows its tracks and modules; keys (1–9,
// Esc) and the operator pill in Presentation Mode; the audience window follows and forwards keys; Admin →
// Organization & Academy (the settings record, departments with their schools, the catalog); a team's home
// department in Team details; nothing changes during a session; accessibility scans; screenshots.
// Runs on any database that has been set up (for example after day8.ts), with `npm run local` running.
// Usage: npx tsx e2e/academy.ts [baseUrl] [screenshotDir]   (CHROME_PATH overrides the Chrome location)
import { chromium, type Page } from 'playwright-core';
import { mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { AppState } from '../shared/types';
import { holdTestId } from './hold';
import { closeAdmin, openAdmin } from './admin';

const BASE = process.argv[2] ?? 'http://127.0.0.1:47800';
const OUT = process.argv[3] ?? 'test-results/academy';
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
const watch = (p: Page, name: string) => {
  p.on('console', (m) => m.type() === 'error' && !m.text().startsWith('Failed to load resource') && consoleErrors.push(`${name}: ${m.text()}`));
  p.on('pageerror', (e) => consoleErrors.push(`${name}: ${e.message}`));
  p.on('response', (r) => r.status() >= 400 && httpErrors.push(`${r.request().method()} ${new URL(r.url()).pathname} ${r.status()}`));
};
watch(page, 'facilitator');
const wait = (ms: number, p: Page = page) => p.waitForTimeout(ms);
const getJson = <T>(path: string) => page.evaluate(async (p) => (await fetch(p)).json(), path) as Promise<T>;
const send = (method: string, path: string, body: unknown) =>
  page.evaluate(async ([m, p, b]) => {
    const r = await fetch(p as string, { method: m as string, headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) });
    return { status: r.status, body: await r.json() };
  }, [method, path, body] as const);
const state = () => getJson<AppState>('/api/state');
const shot = async (name: string) => {
  await wait(500);
  await page.screenshot({ path: `${OUT}/${name}.png` });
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

// ---------- Sign in, Facilitator Mode, no session ----------
await page.goto(BASE);
await page.getByTestId('auth-form').or(page.getByTestId('facilitator-mode')).or(page.getByTestId('presentation-mode')).first().waitFor();
if (await page.getByTestId('auth-form').count()) {
  await page.getByTestId('passphrase').fill(PASS);
  await page.getByTestId('auth-submit').click();
  await page.getByTestId('facilitator-mode').or(page.getByTestId('presentation-mode')).first().waitFor();
}
if ((await state()).session) await send('POST', '/api/session/end', {});
await page.evaluate(() => {
  sessionStorage.setItem('ssa-mode', 'facilitator');
  sessionStorage.setItem('ssa-screen', 'home');
});
await page.reload();
await page.getByTestId('facilitator-mode').waitFor();
await page.getByTestId('carousel').waitFor();
const first = (await state()).teams[0];
const focusTeam = Number(await page.getByTestId('team-details').getAttribute('data-team-id'));

// ---------- Academy home ----------
await page.getByTestId('nav-academy').click();
await page.getByTestId('academy').waitFor();
const s0 = await state();
check('the Academy opens from the side panel', true);
check('the Academy names the organization from its settings record', (await page.getByTestId('academy-org').innerText()).includes(s0.academy.organization.name));
const schoolCards = await page.locator('[data-testid^="academy-school-"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')));
check('the Academy lists Organization-wide first, then each department’s school', schoolCards[0] === 'academy-school-organization-wide' && schoolCards.includes('academy-school-web-services'), schoolCards.join(', '));
check('the Academy is shown for the team in focus', (await page.getByTestId('academy-team').getAttribute('data-team-id')) === String(focusTeam));
check('the team’s home school is marked', (await page.getByTestId('academy-school-web-services').getByTestId('home-school').count()) === 1 && (await page.getByTestId('academy-school-organization-wide').getByTestId('home-school').count()) === 0);
check('each school lists its courses with their status', (await page.getByTestId('academy-school-organization-wide').innerText()).includes('Soft Skills') && (await page.getByTestId('academy-school-web-services').innerText()).includes('Event Services terminology'));
check('the panel explains the Academy', (await page.getByTestId('academy-hint').count()) === 1);
await shot('01-academy-home');
await axeScan(page, 'the Academy home');

// ---------- School ----------
await page.keyboard.press('1');
await page.getByTestId('school').waitFor();
check('key 1 opens the first school (Organization-wide)', (await page.getByTestId('school').getAttribute('data-school-id')) === 'organization-wide');
const softCard = page.getByTestId('school-course-soft-skills');
check('Soft Skills is open, on the Job training track, with eight weekly lessons', (await softCard.innerText()).includes('Open') && (await softCard.innerText()).includes('Job training') && (await softCard.innerText()).includes('8 weekly lessons'));
await shot('02-school-organization-wide');
await axeScan(page, 'a school page');

// ---------- Soft Skills opens the office, unchanged ----------
await softCard.click();
await page.getByTestId('office').waitFor();
check('Soft Skills opens today’s office', (await page.getByTestId('office-title').innerText()).endsWith("'s office"));
check('the office keeps its week index and its way back to the ring', (await page.getByTestId('office-back').count()) === 1 && (await page.locator('[data-testid^="hotspot-"]').count()) >= 8);
await page.keyboard.press('Escape');
await page.getByTestId('carousel').waitFor();
check('Esc in the office still goes back to the team ring', true);

// ---------- A course not open yet ----------
await page.getByTestId('nav-academy').click();
await page.getByTestId('academy-school-web-services').click();
await page.getByTestId('school').waitFor();
await page.getByTestId('school-course-web-terminology').click();
await page.getByTestId('course').waitFor();
check('a module course opens its course page', (await page.getByTestId('course').getAttribute('data-course-id')) === 'web-terminology');
check('it is open (since Stage 2), with its meter and the reference library', (await page.getByTestId('course-soon').count()) === 0 && (await page.getByTestId('course-play').count()) === 1);
check('it shows its track and its nine modules, first and last in place', (await page.getByTestId('course-track').count()) === 1 && (await page.getByTestId('course-module').count()) === 9 && (await page.getByTestId('course-module').first().innerText()).includes('The big picture') && (await page.getByTestId('course-module').last().innerText()).includes('Putting it together'));
await shot('03-course-modules');
await axeScan(page, 'a course page');
await page.getByTestId('crumb-school').click();
await page.getByTestId('school').waitFor();
check('the breadcrumb goes back to the school', (await page.getByTestId('school').getAttribute('data-school-id')) === 'web-services');
await page.getByTestId('school-course-web-terminology').click();
await page.getByTestId('course').waitFor();
await page.keyboard.press('Escape');
await page.getByTestId('school').waitFor();
await page.keyboard.press('Escape');
await page.getByTestId('academy').waitFor();
await page.keyboard.press('Escape');
await page.getByTestId('carousel').waitFor();
check('Esc goes up one level at a time: course → school → Academy → team ring', true);

// ---------- Presentation Mode: the pill ----------
await page.getByTestId('go-presentation').click();
await page.getByTestId('presentation-mode').waitFor();
await page.mouse.move(900, 500);
await page.getByTestId('pill-academy').click();
await page.getByTestId('academy').waitFor();
check('the operator pill opens the Academy from the team ring', true);
await page.keyboard.press('2');
await page.getByTestId('school').waitFor();
await page.mouse.move(800, 400);
await page.getByTestId('pill-up').click();
await page.getByTestId('academy').waitFor();
check('the pill goes up one level', true);
await page.keyboard.press('Control+Shift+F');
await page.getByTestId('go-facilitator').click();
await page.getByTestId('facilitator-mode').waitFor();

// ---------- Audience window ----------
const [audience] = await Promise.all([context.waitForEvent('page'), page.getByTestId('go-audience').click()]);
watch(audience, 'audience');
await audience.setViewportSize({ width: 1280, height: 720 });
await audience.locator('[data-testid="audience-view"][data-connected="true"]').waitFor({ timeout: 8000 });
await page.getByTestId('nav-academy').click();
await audience.getByTestId('academy').waitFor({ timeout: 4000 });
check('the audience window shows the Academy too', (await audience.getByTestId('academy-org').innerText()) === (await page.getByTestId('academy-org').innerText()));
await audience.keyboard.press('2');
await page.getByTestId('school').waitFor({ timeout: 4000 });
await audience.getByTestId('school').waitFor({ timeout: 4000 });
check('a number key in the audience window opens that school in both windows', (await page.getByTestId('school').getAttribute('data-school-id')) === 'web-services' && (await audience.getByTestId('school').getAttribute('data-school-id')) === 'web-services');
await page.getByTestId('close-audience').click();
await audience.waitForEvent('close').catch(() => undefined);

// ---------- Admin → Organization & Academy ----------
await openAdmin(page, 'organization');
check('Admin has an Organization & Academy tab', (await page.getByTestId('organization-panel').count()) === 1);
check('the catalog lists every school and course', (await page.getByTestId('catalog-school').count()) === s0.academy.schools.length && (await page.getByTestId('catalog-course').count()) === 2);
const ORG = 'Northwind Hosting';
await page.getByTestId('org-name').fill(ORG);
await page.getByTestId('org-industry').fill('Web hosting');
await page.getByTestId('org-save').click();
await page.waitForFunction(async (n) => (await (await fetch('/api/state')).json()).academy.organization.name === n, ORG);
check('the organization’s name and industry are saved', (await state()).academy.organization.industry === 'Web hosting');
await page.getByTestId('department-new').fill('Customer Service');
await page.getByTestId('department-add').click();
await page.locator('[data-department-id="customer-service"]').waitFor();
check('adding a department adds its school', (await state()).academy.schools.some((x) => x.id === 'customer-service' && x.title === 'Customer Service'));
check('a department a team calls home can’t be removed (no hold button, a reason instead)', (await page.locator('[data-department-id="web-services"]').getByTestId('department-remove').count()) === 0 && (await page.locator('[data-department-id="web-services"]').innerText()).includes('Home department of'));
const row = page.locator('[data-department-id="customer-service"]');
await row.getByTestId('department-name').fill('Client Care');
await row.getByTestId('department-rename').click();
await page.waitForFunction(async () => (await (await fetch('/api/state')).json()).academy.schools.some((x: { title: string }) => x.title === 'Client Care'));
check('renaming a department renames its school', true);
await page.screenshot({ path: `${OUT}/04-admin-organization.png` });
await axeScan(page, 'Admin → Organization & Academy');

// A team's home department, in Team details.
await openAdmin(page, 'teams');
const teamId = (await state()).teams.find((t) => t.id === focusTeam)?.id ?? first.id;
await page.getByTestId('edit-department').selectOption('customer-service');
await page.getByTestId('save-identity').click();
await page.waitForFunction(async (id) => (await (await fetch('/api/state')).json()).teams.find((t: { id: number }) => t.id === id).departmentId === 'customer-service', teamId);
check('a team’s home department is set in Team details', true);
await closeAdmin(page);
await page.getByTestId('nav-academy').click();
await page.getByTestId('academy-school-customer-service').getByTestId('home-school').waitFor();
check('the Academy marks the new home school', (await page.getByTestId('academy-school-web-services').getByTestId('home-school').count()) === 0);
check('an empty school says so', (await page.getByTestId('academy-school-customer-service').innerText()).includes('No courses yet'));
await shot('05-academy-three-schools');
await page.getByTestId('academy-school-customer-service').click();
await page.getByTestId('school-empty').waitFor();
check('an empty school page says it has no courses yet', true);

// Back to the first department, then the new one can go.
await openAdmin(page, 'teams');
await page.getByTestId('edit-department').selectOption('web-services');
await page.getByTestId('save-identity').click();
await page.waitForFunction(async (id) => (await (await fetch('/api/state')).json()).teams.find((t: { id: number }) => t.id === id).departmentId === 'web-services', teamId);
await openAdmin(page, 'organization');
await page.locator('[data-department-id="customer-service"]').getByTestId('department-remove').waitFor();
await holdTestId(page, 'department-remove');
await page.locator('[data-department-id="customer-service"]').waitFor({ state: 'detached' });
check('a department nothing uses is removed with its school (press and hold)', !(await state()).academy.schools.some((x) => x.id === 'customer-service'));
await closeAdmin(page);
// The school page that was on stage is gone: the stage offers the way back.
await page.getByTestId('nav-academy').click();
await page.getByTestId('academy').waitFor();

// ---------- During a session ----------
await page.getByTestId('nav-home').click();
await holdTestId(page, 'start-session');
await page.getByTestId('running-session').waitFor();
const sessionTeam = (await state()).session!.teamId;
await page.getByTestId('nav-academy').click();
await page.getByTestId('academy').waitFor();
check('during a session the Academy is shown for the session team', (await page.getByTestId('academy-team').getAttribute('data-team-id')) === String(sessionTeam) && (await page.getByTestId('academy-team').innerText()).includes("Today's session"));
await page.keyboard.press('1');
await page.getByTestId('school-course-soft-skills').click();
await page.getByTestId('office').waitFor();
check('during a session Soft Skills opens the session team’s office', (await page.getByTestId('office').getAttribute('data-team-id')) === String(sessionTeam));
await openAdmin(page, 'organization');
check('the organization settings wait until the session ends', await page.getByTestId('org-name').isDisabled());
const refused = await send('PUT', '/api/organization', { name: 'Elsewhere', industry: '' });
check('the server refuses a settings change during a session', refused.status === 409 && (refused.body as { error: string }).error === 'session_active');
await closeAdmin(page);
await holdTestId(page, 'end-session');
await page.getByTestId('start-session').waitFor();

// Put the organization back as it was.
await send('PUT', '/api/organization', s0.academy.organization);

check('no console errors', consoleErrors.length === 0, consoleErrors.join(' | '));
const expected = ['PUT /api/organization 409'];
const unexpected = httpErrors.filter((e) => !expected.includes(e));
check('no unexpected failed requests', unexpected.length === 0, unexpected.join(', ') || httpErrors.join(', '));

await browser.close();
console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
