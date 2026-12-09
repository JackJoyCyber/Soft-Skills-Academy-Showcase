// Sign-in tools and the presenter role: change and reset the facilitator passphrase, a presenter
// passphrase with run-only rights (checked on the server), and corrections outside a lesson.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { call, PASSPHRASE, resetDb, setupAndSignIn, sql, uuid } from './helpers.js';
import { closePool } from '../server/db.js';
import type { AuthStatus, CohortResults, TeamCard, TeamHistory, TeamLessonState } from '../shared/types.js';

afterAll(closePool);

const PRESENTER = 'a calm voice on the call';
let fac: string;
const cookieOf = (r: { setCookies?: string[] }) => r.setCookies![0].split(';')[0];
const login = async (passphrase: string) => call('POST', '/api/auth/login', { passphrase });
const status = async (cookie?: string) => (await call('GET', '/api/auth/status', undefined, cookie)).body as AuthStatus;

async function presenterCookie() {
  expect((await call('PUT', '/api/auth/presenter', { passphrase: PRESENTER }, fac)).status).toBe(200);
  const r = await login(PRESENTER);
  expect(r.status).toBe(200);
  return cookieOf(r);
}

describe('facilitator passphrase', () => {
  beforeEach(async () => {
    await resetDb();
    fac = await setupAndSignIn();
  });

  it('changes with the current passphrase, signs out every other browser, and keeps this one', async () => {
    const other = cookieOf(await login(PASSPHRASE));
    expect((await call('POST', '/api/auth/passphrase', { current: 'not the passphrase', passphrase: 'a brand new passphrase' }, fac)).body).toMatchObject({ error: 'wrong_passphrase' });
    expect((await call('POST', '/api/auth/passphrase', { current: PASSPHRASE, passphrase: 'too short' }, fac)).status).toBe(400);
    expect((await call('POST', '/api/auth/passphrase', { current: PASSPHRASE, passphrase: 'a brand new passphrase' }, fac)).status).toBe(200);
    expect((await status(fac)).signedIn).toBe(true);
    expect((await status(other)).signedIn).toBe(false);
    expect((await login(PASSPHRASE)).status).toBe(401);
    expect((await login('a brand new passphrase')).status).toBe(200);
  });

  it('resets with the setup code when forgotten: everyone is signed out, learning data stays', async () => {
    await call('POST', '/api/session/start', { id: uuid(), teamId: 2 }, fac);
    await call('POST', '/api/session/end', {}, fac);
    expect((await call('POST', '/api/auth/reset', { setupCode: 'wrong code', passphrase: 'remembered at last ok' })).body).toMatchObject({ error: 'wrong_setup_code' });
    const r = await call('POST', '/api/auth/reset', { setupCode: 'test-setup-code', passphrase: 'remembered at last ok' });
    expect(r.status).toBe(200);
    expect((await status(cookieOf(r))).role).toBe('facilitator');
    expect((await status(fac)).signedIn).toBe(false);
    expect((await login('remembered at last ok')).status).toBe(200);
    expect((await sql('select count(*)::int as n from training_sessions'))[0].n).toBe(1);
  });

  it('counts wrong setup codes toward the sign-in lockout', async () => {
    for (let i = 0; i < 8; i++) await call('POST', '/api/auth/reset', { setupCode: `nope ${i}`, passphrase: 'remembered at last ok' });
    expect((await call('POST', '/api/auth/reset', { setupCode: 'test-setup-code', passphrase: 'remembered at last ok' })).status).toBe(429);
  });
});

describe('presenter sign-in', () => {
  beforeEach(async () => {
    await resetDb();
    fac = await setupAndSignIn();
  });

  it('is off until the facilitator sets it; it must differ from the facilitator passphrase', async () => {
    expect((await login(PRESENTER)).status).toBe(401);
    expect((await status(fac)).presenterEnabled).toBe(false);
    expect((await call('PUT', '/api/auth/presenter', { passphrase: PASSPHRASE }, fac)).body).toMatchObject({ error: 'same_as_facilitator' });
    const pres = await presenterCookie();
    expect(await status(pres)).toMatchObject({ signedIn: true, role: 'presenter' });
    expect((await status(pres)).presenterEnabled).toBeUndefined();
    expect((await status(fac)).presenterEnabled).toBe(true);
    // The presenter can't change sign-in settings.
    expect((await call('PUT', '/api/auth/presenter', { passphrase: null }, pres)).body).toMatchObject({ error: 'facilitator_only' });
    expect((await call('POST', '/api/auth/passphrase', { current: PRESENTER, passphrase: 'taking over the app now' }, pres)).status).toBe(403);
    // Turning it off signs presenters out and refuses the old passphrase.
    expect((await call('PUT', '/api/auth/presenter', { passphrase: null }, fac)).status).toBe(200);
    expect((await status(pres)).signedIn).toBe(false);
    expect((await login(PRESENTER)).status).toBe(401);
  });

  it('runs a session and a lesson (its growth counts), but no bonus, voids, teams, data or corrections', async () => {
    const pres = await presenterCookie();
    expect((await call('GET', '/api/state', undefined, pres)).status).toBe(200);
    expect((await call('POST', '/api/session/start', { id: uuid(), teamId: 1 }, pres)).status).toBe(200);
    const begin = await call('POST', '/api/teams/1/attempts', { id: uuid(), week: 1, replay: false }, pres);
    const attemptId = (begin.body as TeamLessonState).attempt!.id;
    for (const [k, c] of [['d1', 'B'], ['d2', 'D'], ['d3', 'C'], ['d4', 'A']]) expect((await call('POST', `/api/attempts/${attemptId}/decisions`, { id: uuid(), decisionKey: k, choiceKey: c }, pres)).status).toBe(200);
    expect((await call('POST', `/api/attempts/${attemptId}/complete`, {}, pres)).status).toBe(200);
    expect(((await call('GET', '/api/teams/1', undefined, pres)).body as { team: TeamCard }).team.progress).toMatchObject({ xp: 140, lessonsApproved: 1 });
    const bonus = { id: uuid(), xp: 5, traits: {}, reason: 'Great debate' };
    expect((await call('POST', `/api/attempts/${attemptId}/bonus`, bonus, pres)).body).toMatchObject({ error: 'facilitator_only' });
    expect((await call('POST', `/api/attempts/${attemptId}/approve`, { bonus }, pres)).status).toBe(200); // an older page's queued approval: nothing to add
    expect((await call('GET', '/api/teams/1/history', undefined, pres)).status).toBe(200);
    const d1 = ((await call('GET', '/api/teams/1/history', undefined, pres)).body as TeamHistory).attempts[0].decisions[0];
    const refused: [string, string, unknown][] = [
      ['POST', `/api/decisions/${d1.id}/void`, { reason: 'Wrong pick' }],
      ['POST', '/api/teams/1/unlocks', { week: 3, reason: 'Ahead of schedule' }],
      ['POST', '/api/teams/1/corrections', { id: uuid(), xp: 5, traits: {}, reason: 'Missed bonus' }],
      ['PUT', '/api/teams/2/identity', { teamName: 'Team Renamed', characterName: 'Avery' }],
      ['POST', '/api/teams', { teamName: 'Team New', characterName: 'Maya', characterId: 'maya' }],
      ['GET', '/api/export', undefined],
      ['GET', '/api/backups', undefined],
      ['GET', '/api/results', undefined],
      ['POST', '/api/reset', { teams: 'keep' }],
      ['POST', '/api/teams/1/runs/delete', { ids: [uuid()] }],
    ];
    for (const [method, path, body] of refused) expect((await call(method, path, body, pres)).body, `${method} ${path}`).toMatchObject({ error: 'facilitator_only' });
    expect((await call('POST', '/api/session/end', {}, pres)).status).toBe(200);
  });
});

describe('correction outside a lesson', () => {
  beforeEach(async () => {
    await resetDb();
    fac = await setupAndSignIn();
  });

  const team = async (id = 1) => ((await call('GET', `/api/teams/${id}`, undefined, fac)).body as { team: TeamCard }).team.progress!;

  it('adds XP and trait points with a reason during the team session, once per request, within the adjustment limits', async () => {
    const body = { id: uuid(), xp: 12, traits: { empathy: 2 }, reason: 'Ran the role-play again after the session' };
    expect((await call('POST', '/api/teams/1/corrections', body, fac)).body).toMatchObject({ error: 'no_session' });
    await call('POST', '/api/session/start', { id: uuid(), teamId: 1 }, fac);
    expect((await call('POST', '/api/teams/2/corrections', { ...body, id: uuid() }, fac)).status).toBe(403); // not the session team
    expect((await call('POST', '/api/teams/1/corrections', { ...body, reason: 'no' }, fac)).status).toBe(400);
    expect((await call('POST', '/api/teams/1/corrections', { ...body, xp: 31 }, fac)).status).toBe(400);
    expect((await call('POST', '/api/teams/1/corrections', { ...body, xp: 0, traits: {} }, fac)).status).toBe(400);
    expect((await call('POST', '/api/teams/1/corrections', body, fac)).status).toBe(200);
    expect((await call('POST', '/api/teams/1/corrections', body, fac)).status).toBe(200); // retried: written once
    expect(await team()).toMatchObject({ xp: 12, traits: expect.objectContaining({ empathy: 12 }) });
    expect((await call('POST', '/api/teams/1/corrections', { id: uuid(), xp: -12, traits: { empathy: -2 }, reason: 'Undo: entered on the wrong team' }, fac)).status).toBe(200);
    expect(await team()).toMatchObject({ xp: 0, traits: expect.objectContaining({ empathy: 10 }) });
    const h = (await call('GET', '/api/teams/1/history', undefined, fac)).body as TeamHistory;
    expect(h.corrections.map((c) => [c.xp, c.reason])).toEqual([
      [12, 'Ran the role-play again after the session'],
      [-12, 'Undo: entered on the wrong team'],
    ]);
    await call('POST', '/api/session/end', {}, fac);
    const results = (await call('GET', '/api/results', undefined, fac)).body as CohortResults;
    expect(results.teams.find((t) => t.id === 1)!.corrections).toHaveLength(2);
  });
});

describe('corrections to past lessons, in a session opened for corrections', () => {
  beforeEach(async () => {
    await resetDb();
    fac = await setupAndSignIn();
  });

  const team = async (id = 1) => ((await call('GET', `/api/teams/${id}`, undefined, fac)).body as { team: TeamCard }).team.progress!;
  const history = async (id = 1) => (await call('GET', `/api/teams/${id}/history`, undefined, fac)).body as TeamHistory;

  /** Week 1 played in a training session: strongest moves B, D, C. Leaves it unfinished when finish = false. */
  async function playWeek1(finish = true) {
    await call('POST', '/api/session/start', { id: uuid(), teamId: 1 }, fac);
    const attemptId = ((await call('POST', '/api/teams/1/attempts', { id: uuid(), week: 1, replay: false }, fac)).body as TeamLessonState).attempt!.id;
    for (const [k, c] of [['d1', 'B'], ['d2', 'D'], ['d3', 'C'], ['d4', 'A']]) await call('POST', `/api/attempts/${attemptId}/decisions`, { id: uuid(), decisionKey: k, choiceKey: c }, fac);
    if (finish) expect((await call('POST', `/api/attempts/${attemptId}/complete`, {}, fac)).status).toBe(200);
    await call('POST', '/api/session/end', {}, fac);
    return attemptId;
  }

  it('opens one team for corrections (facilitator only), runs no lesson in it and does not count it as a training session', async () => {
    const attemptId = await playWeek1();
    const pres = await presenterCookie();
    expect((await call('POST', '/api/session/start', { id: uuid(), teamId: 1, purpose: 'corrections' }, pres)).body).toMatchObject({ error: 'facilitator_only' });
    const open = await call('POST', '/api/session/start', { id: uuid(), teamId: 1, purpose: 'corrections' }, fac);
    expect(open.body).toMatchObject({ session: { teamId: 1, purpose: 'corrections' } });
    expect((await call('GET', '/api/state', undefined, fac)).body).toMatchObject({ session: { purpose: 'corrections' } });
    expect((await call('POST', '/api/teams/1/attempts', { id: uuid(), week: 2, replay: false }, fac)).body).toMatchObject({ error: 'corrections_session' });
    expect((await call('GET', '/api/teams/2/history', undefined, fac)).status).toBe(403); // separation holds
    // A decision of the completed lesson can be voided here.
    const d2 = (await history()).attempts[0].decisions[1];
    expect((await call('POST', `/api/decisions/${d2.id}/void`, { reason: 'Picked by mistake, agreed with the team' }, fac)).status).toBe(200);
    const correction = { id: uuid(), xp: 10, traits: { empathy: 1 }, reason: 'Credit for the follow-up role-play', attemptId };
    expect((await call('POST', '/api/teams/1/corrections', correction, fac)).status).toBe(200);
    await call('POST', '/api/session/end', {}, fac);
    const results = (await call('GET', '/api/results', undefined, fac)).body as CohortResults;
    const t1 = results.teams.find((t) => t.id === 1)!;
    expect(t1.sessions).toBe(1); // the training session only
    expect(t1.corrections).toEqual([expect.objectContaining({ xp: 10, week: 1, attemptId })]);
    expect(t1.lessons[0].xp).toBe((await team()).xp - 10); // the lesson's own XP leaves the correction out
  });

  it('shows what a lesson earned, by source, and keeps a correction between 0 and what the lesson can earn', async () => {
    const attemptId = await playWeek1(); // B D C A: every strongest move
    await call('POST', '/api/session/start', { id: uuid(), teamId: 1, purpose: 'corrections' }, fac);
    const e = (await history()).attempts[0].earnings!;
    expect(e.xp).toEqual({ decisions: 120, completion: 20, recovery: 0, bonus: 0, corrections: 0, total: 140 });
    expect(e.max.xp).toBe(155); // 4 × 30 + 20 + 15 bonus room
    expect(e.maxParts).toEqual({ decisions: 4, perDecision: 30, completion: 20, recovery: 0, bonusRoom: 15 });
    // Week 1's focus traits score at completion; each strongest move scores its own traits.
    const prioritization = e.scoring.find((s) => s.trait === 'prioritization')!;
    expect(prioritization.from).toContain('completion +1');
    expect(prioritization.from.some((f) => f.startsWith('Decision'))).toBe(true);
    const sum = (map: Partial<Record<string, number>>) => Object.values(map).reduce((x: number, y) => x + (y ?? 0), 0);
    expect(sum(e.traits)).toBe(4 * 5 + 3); // [3,1,1] per decision, +1 per focus trait
    expect(e.max.traits.prioritization).toBe((e.traits.prioritization ?? 0) + 2); // + bonus room
    // Above the maximum or below 0: refused, with the reason.
    const fix = (xp: number, traits: Record<string, number> = {}) => call('POST', '/api/teams/1/corrections', { id: uuid(), xp, traits, reason: 'Checking the limits', attemptId }, fac);
    const over = await fix(16);
    expect(over.body).toMatchObject({ error: 'correction_limit' });
    expect((over.body as { message: string }).message).toContain('between 0 and 155 XP');
    expect((await fix(15)).status).toBe(200);
    expect((await fix(1)).body).toMatchObject({ error: 'correction_limit' });
    expect((await fix(-30)).status).toBe(200);
    expect((await fix(-30)).status).toBe(200);
    expect((await fix(-30)).status).toBe(200);
    expect((await fix(-30)).status).toBe(200);
    expect((await fix(-30)).status).toBe(200); // 155 − 150 = 5
    expect((await fix(-6)).body).toMatchObject({ error: 'correction_limit' }); // would be −1
    expect((await fix(0, { empathy: 3 })).body).toMatchObject({ error: 'correction_limit' }); // Week 1 scores no empathy: bonus room only
    expect((await fix(0, { empathy: 2 })).status).toBe(200);
    const after = (await history()).attempts[0].earnings!;
    expect(after.xp).toMatchObject({ corrections: -135, total: 5 });
  });

  it('links a correction to a completed lesson of the same team; shows it under that lesson', async () => {
    const attemptId = await playWeek1();
    const before = (await team()).xp;
    await call('POST', '/api/session/start', { id: uuid(), teamId: 1, purpose: 'corrections' }, fac);
    const body = { id: uuid(), xp: -5, traits: {}, reason: 'Recorded twice in the room', attemptId };
    expect((await call('POST', '/api/teams/1/corrections', { ...body, attemptId: uuid() }, fac)).body).toMatchObject({ error: 'no_attempt' });
    expect((await call('POST', '/api/teams/1/corrections', body, fac)).status).toBe(200);
    expect((await call('POST', '/api/teams/1/corrections', body, fac)).status).toBe(200); // retried: once
    expect((await team()).xp).toBe(before - 5);
    const h = await history();
    expect(h.corrections).toEqual([expect.objectContaining({ xp: -5, attemptId, week: 1 })]);
    expect(h.attempts[0].events.some((e) => e.kind === 'correction')).toBe(false); // listed with the corrections, not the approval
    await call('POST', '/api/session/end', {}, fac);
    // Another team's lesson can't be corrected through this team.
    await call('POST', '/api/session/start', { id: uuid(), teamId: 2, purpose: 'corrections' }, fac);
    expect((await call('POST', '/api/teams/2/corrections', { ...body, id: uuid() }, fac)).body).toMatchObject({ error: 'no_attempt' });
  });

  it('refuses a correction to a lesson that is not finished', async () => {
    const attemptId = await playWeek1(false);
    await call('POST', '/api/session/start', { id: uuid(), teamId: 1, purpose: 'corrections' }, fac);
    expect((await call('POST', '/api/teams/1/corrections', { id: uuid(), xp: 5, traits: {}, reason: 'Too early for this', attemptId }, fac)).body).toMatchObject({ error: 'not_approved' });
  });

  it('still reads corrections saved before 009 (adjustments with no lesson)', async () => {
    await sql(`insert into progression_events (id, team_id, attempt_id, kind, xp, traits, reason) values ($1, 1, null, 'adjustment', 7, '{}', 'Saved by the 008 code')`, [uuid()]);
    expect((await history()).corrections).toEqual([expect.objectContaining({ xp: 7, reason: 'Saved by the 008 code', attemptId: null, week: null })]);
    expect((await team()).xp).toBe(7);
  });
});
