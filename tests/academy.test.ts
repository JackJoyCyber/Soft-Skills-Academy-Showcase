// The Academy shell (Stage 1, migration 012): the catalog of schools, courses, tracks and modules, the
// organization's settings record and departments, every team's home department, existing history tagged
// Organization-wide → Soft Skills, and export / restore of the new settings (older exports still restore).
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import pg from 'pg';
import { call, resetDb, setupAndSignIn, sql, TEST_DB, uuid } from './helpers.js';
import { closePool, getPool } from '../server/db.js';
import { migrateWith, readMigrations } from '../scripts/migrate.js';
import { checksumTables, exportAll, fileFingerprint, importAll, OPTIONAL_TABLES, type ExportFile } from '../server/backup-core.js';
import { slugFor } from '../server/academy.js';
import type { AppState } from '../shared/types.js';

afterAll(closePool);

let cookie: string;
const state = async () => (await call('GET', '/api/state', undefined, cookie)).body as AppState;
const start = (teamId: number, purpose: 'training' | 'corrections' = 'training') => call('POST', '/api/session/start', { id: uuid(), teamId, purpose }, cookie);
const end = () => call('POST', '/api/session/end', {}, cookie);
const identity = (s: AppState, id: number) => {
  const t = s.teams.find((x) => x.id === id)!;
  return { teamName: t.teamName, characterName: t.characterName, pronouns: t.pronouns, paletteKey: t.paletteKey };
};

describe('the catalog', () => {
  beforeEach(async () => {
    await resetDb();
    cookie = await setupAndSignIn();
  });

  it('comes with the state: Organization-wide first, then each department; Soft Skills opens the office', async () => {
    const { academy, teams } = await state();
    expect(academy.organization).toEqual({ name: 'Our organization', industry: 'Event planning' });
    expect(academy.departments).toEqual([{ id: 'web-services', name: 'Event Services' }]);
    expect(academy.schools.map((s) => [s.id, s.departmentId])).toEqual([
      ['organization-wide', null],
      ['web-services', 'web-services'],
    ]);
    const soft = academy.schools[0].courses;
    expect(soft.map((c) => [c.id, c.status, c.player])).toEqual([['soft-skills', 'open', 'office']]);
    expect(soft[0].tracks.map((t) => t.kind)).toEqual(['job']);
    expect(soft[0].modules.map((m) => m.week)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    const terms = academy.schools[1].courses[0];
    expect([terms.id, terms.status, terms.player]).toEqual(['web-terminology', 'open', 'modules']); // open since Stage 2 (013)
    expect(terms.tracks.map((t) => t.kind)).toEqual(['familiarity']);
    expect(terms.modules.map((m) => m.title)[0]).toBe('The big picture');
    expect(terms.modules.map((m) => m.title).at(-1)).toBe('Putting it together');
    expect(terms.modules).toHaveLength(9);
    expect(terms.modules.every((m) => m.tag === 'familiarity' && m.week === null)).toBe(true);
    // Every team starts in the first department.
    expect(teams.map((t) => t.departmentId)).toEqual(['web-services', 'web-services', 'web-services', 'web-services', 'web-services']);
  });

  it('is readable during a session and by the presenter, who cannot change it', async () => {
    expect((await call('PUT', '/api/auth/presenter', { passphrase: 'a calm voice on the call' }, cookie)).status).toBe(200);
    const login = await call('POST', '/api/auth/login', { passphrase: 'a calm voice on the call' });
    const presenter = login.setCookies![0].split(';')[0];
    expect((await start(1)).status).toBe(200);
    const s = (await call('GET', '/api/state', undefined, presenter)).body as AppState;
    expect(s.academy.schools).toHaveLength(2);
    expect((await call('PUT', '/api/organization', { name: 'Elsewhere', industry: '' }, presenter)).body).toMatchObject({ error: 'facilitator_only' });
    expect((await call('POST', '/api/departments', { name: 'Sales' }, presenter)).body).toMatchObject({ error: 'facilitator_only' });
    // The facilitator waits for the session to end.
    expect((await call('PUT', '/api/organization', { name: 'Elsewhere', industry: '' }, cookie)).body).toMatchObject({ error: 'session_active' });
    expect((await call('POST', '/api/departments', { name: 'Sales' }, cookie)).body).toMatchObject({ error: 'session_active' });
  });
});

describe('organization settings and departments', () => {
  beforeEach(async () => {
    await resetDb();
    cookie = await setupAndSignIn();
  });

  it('keeps one settings record: name and industry', async () => {
    expect((await call('PUT', '/api/organization', { name: '  ', industry: '' }, cookie)).status).toBe(400);
    expect((await call('PUT', '/api/organization', { name: 'x'.repeat(81), industry: '' }, cookie)).status).toBe(400);
    const r = await call('PUT', '/api/organization', { name: ' Northwind Hosting ', industry: 'Hosting' }, cookie);
    expect(r.status).toBe(200);
    expect((r.body as AppState).academy.organization).toEqual({ name: 'Northwind Hosting', industry: 'Hosting' });
    expect(await sql('select count(*)::int as n from organization')).toEqual([{ n: 1 }]);
  });

  it('adds a department with its own school, renames both, and removes one only when nothing uses it', async () => {
    let s = (await call('POST', '/api/departments', { name: 'Customer Service' }, cookie)).body as AppState;
    expect(s.academy.departments.map((d) => d.id)).toEqual(['web-services', 'customer-service']);
    expect(s.academy.schools.map((x) => [x.id, x.title, x.departmentId])).toEqual([
      ['organization-wide', 'Organization-wide', null],
      ['web-services', 'Event Services', 'web-services'],
      ['customer-service', 'Customer Service', 'customer-service'],
    ]);
    expect(s.academy.schools[2].courses).toEqual([]);
    // Names are unique (any case).
    expect((await call('POST', '/api/departments', { name: 'customer service' }, cookie)).body).toMatchObject({ error: 'department_exists' });

    s = (await call('PUT', '/api/departments/customer-service', { name: 'Client Care' }, cookie)).body as AppState;
    expect(s.academy.departments[1]).toEqual({ id: 'customer-service', name: 'Client Care' });
    expect(s.academy.schools[2].title).toBe('Client Care');
    expect((await call('PUT', '/api/departments/web-services', { name: 'Client Care' }, cookie)).body).toMatchObject({ error: 'department_exists' });
    expect((await call('PUT', '/api/departments/nope', { name: 'X' }, cookie)).status).toBe(404);

    // A team's home department stays; so does a school with courses.
    await call('PUT', '/api/teams/2/identity', { ...identity(s, 2), departmentId: 'customer-service' }, cookie);
    expect((await call('POST', '/api/departments/customer-service/remove', {}, cookie)).body).toMatchObject({ error: 'department_in_use' });
    s = await state();
    await call('PUT', '/api/teams/2/identity', { ...identity(s, 2), departmentId: 'web-services' }, cookie);
    expect((await call('POST', '/api/departments/web-services/remove', {}, cookie)).body).toMatchObject({ error: 'department_in_use' });
    s = (await call('POST', '/api/departments/customer-service/remove', {}, cookie)).body as AppState;
    expect(s.academy.departments.map((d) => d.id)).toEqual(['web-services']);
    expect(s.academy.schools.map((x) => x.id)).toEqual(['organization-wide', 'web-services']);
    // The last department stays.
    await sql("update teams set department_id = null");
    expect((await call('POST', '/api/departments/web-services/remove', {}, cookie)).body).toMatchObject({ error: 'last_department' });
    await call('POST', '/api/departments', { name: 'Sales' }, cookie);
    expect((await call('POST', '/api/departments/web-services/remove', {}, cookie)).body).toMatchObject({ error: 'department_has_courses' });
  });

  it('makes readable, unique ids', () => {
    expect(slugFor('Café & Bar Ops', new Set())).toBe('cafe-bar-ops');
    expect(slugFor('Sales', new Set(['sales']))).toBe('sales-2');
    expect(slugFor('!!!', new Set())).toBe('department');
  });
});

describe('home departments on teams', () => {
  beforeEach(async () => {
    await resetDb();
    cookie = await setupAndSignIn();
  });

  it('are set in the team details, given to new teams, kept when a team starts over or the group resets', async () => {
    await call('POST', '/api/departments', { name: 'Sales' }, cookie);
    let s = await state();
    expect((await call('PUT', '/api/teams/1/identity', { ...identity(s, 1), departmentId: 'nowhere' }, cookie)).body).toMatchObject({ error: 'no_department' });
    s = (await call('PUT', '/api/teams/1/identity', { ...identity(s, 1), departmentId: 'sales' }, cookie)).body as AppState;
    expect(s.teams[0].departmentId).toBe('sales');
    // A save without a department (queued by an older page) keeps it.
    s = (await call('PUT', '/api/teams/1/identity', { ...identity(s, 1), teamName: 'Team Bay' }, cookie)).body as AppState;
    expect(s.teams[0]).toMatchObject({ teamName: 'Team Bay', departmentId: 'sales' });

    const added = (await call('POST', '/api/teams', { teamName: 'Team Orchard', characterName: 'Maya', characterId: 'maya', pronouns: { subject: 'she', object: 'her', possessive: 'her' }, paletteKey: 'teal' }, cookie)).body as { teamId: number; state: AppState };
    expect(added.state.teams.find((t) => t.id === added.teamId)!.departmentId).toBe('web-services');
    const chosen = (await call('POST', '/api/teams', { teamName: 'Team Brook', characterName: 'Leo', characterId: 'leo', pronouns: { subject: 'he', object: 'him', possessive: 'his' }, paletteKey: 'plum', departmentId: 'sales' }, cookie)).body as { teamId: number; state: AppState };
    expect(chosen.state.teams.find((t) => t.id === chosen.teamId)!.departmentId).toBe('sales');

    // Start over: the fresh copy keeps the department, and so does the archived one.
    await start(1);
    await end();
    const restarted = (await call('POST', '/api/teams/1/restart', {}, cookie)).body as { teamId: number; state: AppState };
    expect(restarted.state.teams.find((t) => t.id === restarted.teamId)!.departmentId).toBe('sales');
    expect(restarted.state.archivedTeams.find((t) => t.id === 1)!.departmentId).toBe('sales');

    // Reset to the five starting teams: they get the first department; the settings stay.
    expect((await call('GET', '/api/export', undefined, cookie)).status).toBe(200);
    s = ((await call('POST', '/api/reset', { teams: 'defaults' }, cookie)).body as { state: AppState }).state;
    expect(s.teams.map((t) => t.departmentId)).toEqual(Array(5).fill('web-services'));
    expect(s.academy.departments.map((d) => d.id)).toEqual(['web-services', 'sales']);
  });
});

describe('existing history', () => {
  it('is tagged Organization-wide → Soft Skills by the migration, row for row, and stays add-only', async () => {
    const c = new pg.Client({ connectionString: TEST_DB });
    await c.connect();
    await c.query('drop schema public cascade; create schema public;');
    await c.end();
    const all = readMigrations();
    const before = all.filter((m) => m.name < '012');
    await migrateWith(TEST_DB, before, () => undefined);
    // History written by the code before the Academy (migrations 001-011).
    const session = uuid();
    const attempt = uuid();
    const decision = uuid();
    await sql('insert into training_sessions (id, team_id) values ($1, 1)', [session]);
    await sql(`insert into attempts (id, team_id, week, kind, content_version, status, session_id, completed_at, approved_at, decision_count)
               values ($1, 1, 1, 'original', 'v', 'completed', $2, now(), now(), 4)`, [attempt, session]);
    await sql(`insert into decisions (id, attempt_id, team_id, week, decision_key, choice_key, rating, scenario_snapshot, choice_snapshot, xp)
               values ($1, $2, 1, 1, 'd1', 'B', 'strongest', 's', 'c', 30)`, [decision, attempt]);
    await sql(`insert into progression_events (id, team_id, attempt_id, kind, xp) values ($1, 1, $2, 'decision', 30), ($3, 1, $2, 'completion', 20)`, [uuid(), attempt, uuid()]);
    await sql(`insert into lesson_unlocks (id, team_id, week, reason) values ($1, 1, 3, 'ahead')`, [uuid()]);
    await sql(`insert into notes (id, team_id, week, body) values ($1, 1, 1, 'a note')`, [uuid()]);
    await sql('update training_sessions set ended_at = now()');
    const snapshot = async () => ({
      attempts: await sql('select id, team_id, week, kind, status, progress, completed_at, approved_at, decision_count from attempts order by id'),
      decisions: await sql('select * from decisions order by id'),
      events: await sql('select id, team_id, attempt_id, kind, xp, traits, created_at from progression_events order by id'),
    });
    const was = await snapshot();

    await migrateWith(TEST_DB, all, () => undefined);
    expect(await snapshot()).toEqual(was);
    for (const t of ['attempts', 'progression_events', 'lesson_unlocks', 'notes']) {
      expect(await sql(`select distinct course_id from ${t}`), t).toEqual([{ course_id: 'soft-skills' }]);
    }
    expect(await sql('select distinct department_id from teams')).toEqual([{ department_id: 'web-services' }]);
    // The views read the tag; the history stays add-only and a lesson's course can't change.
    expect(await sql('select course_id from scoped_attempts')).toEqual([{ course_id: 'soft-skills' }]);
    await expect(sql("update attempts set course_id = 'web-terminology'")).rejects.toThrow(/identity cannot change/);
    await expect(sql("update progression_events set course_id = 'web-terminology'")).rejects.toThrow(/add-only/);
    // The app reads the same totals as before.
    cookie = await setupAndSignIn();
    expect((await state()).teams[0].progress).toMatchObject({ xp: 50, lessonsCompleted: 1, completedWeeks: [1] });
  });
});

describe('export and restore', () => {
  beforeEach(async () => {
    await resetDb();
    cookie = await setupAndSignIn();
  });

  const exportNow = async () => {
    const c = await getPool().connect();
    return exportAll(c, 'test').finally(() => c.release());
  };
  const restore = async (file: unknown) => {
    const c = await getPool().connect();
    return importAll(c, file).finally(() => c.release());
  };

  it('carries the organization, its departments and every team’s home department', async () => {
    await call('PUT', '/api/organization', { name: 'Northwind Hosting', industry: 'Hosting' }, cookie);
    await call('POST', '/api/departments', { name: 'Sales' }, cookie);
    const s = await state();
    await call('PUT', '/api/teams/3/identity', { ...identity(s, 3), departmentId: 'sales' }, cookie);
    await start(3);
    await end();
    const file = await exportNow();
    expect(file.tables.departments!.map((d) => d.id)).toEqual(['sales', 'web-services']);

    await resetDb();
    const report = await restore(file);
    expect(report.tables.every((t) => t.match)).toBe(true);
    expect(report.tables.map((t) => t.table).slice(0, 4)).toEqual(['organization', 'departments', 'schools', 'teams']);
    cookie = await setupAndSignIn();
    const after = await state();
    expect(after.academy.organization).toEqual({ name: 'Northwind Hosting', industry: 'Hosting' });
    expect(after.academy.schools.map((x) => x.id)).toEqual(['organization-wide', 'web-services', 'sales']);
    expect(after.teams.find((t) => t.id === 3)!.departmentId).toBe('sales');
  });

  it('an export from before the Academy (no settings, no departments, migrations 001-011) still restores', async () => {
    await start(2);
    await end();
    const file = (await exportNow()) as ExportFile;
    for (const t of OPTIONAL_TABLES) delete (file.tables as Record<string, unknown>)[t];
    file.tables.teams = file.tables.teams.map(({ department_id: _drop, ...rest }) => rest);
    file.migrations = file.migrations.filter((m) => m < '012');
    file.checksums = checksumTables(file.tables);
    file.sha256 = fileFingerprint(file.checksums);
    expect(Object.keys(file.checksums)).not.toContain('organization');

    await resetDb();
    await call('PUT', '/api/organization', { name: 'Kept here', industry: '' }, await setupAndSignIn());
    await sql('delete from facilitator; delete from auth_sessions');
    const report = await restore(file);
    expect(report.tables.every((t) => t.match)).toBe(true);
    expect(report.tables.map((t) => t.table)).not.toContain('organization');
    cookie = await setupAndSignIn();
    const after = await state();
    expect(after.academy.organization.name).toBe('Kept here');
    expect(after.teams.map((t) => t.departmentId)).toEqual(Array(5).fill('web-services'));
  });

  it('reads a database not yet migrated to 012 like an older export (the nightly job may run first)', async () => {
    const c = new pg.Client({ connectionString: TEST_DB });
    await c.connect();
    await c.query('drop schema public cascade; create schema public;');
    await migrateWith(TEST_DB, readMigrations().filter((m) => m.name < '012'), () => undefined);
    try {
      const file = await exportAll(c, 'test');
      expect(Object.keys(file.tables)).toEqual(['teams', 'training_sessions', 'lesson_unlocks', 'attempts', 'decisions', 'decision_voids', 'progression_events', 'notes']);
      await resetDb();
      const report = await restore(file);
      expect(report.tables.every((t) => t.match)).toBe(true);
    } finally {
      await c.end();
    }
  });

  it('refuses a file whose settings were edited', async () => {
    const file = await exportNow();
    (file.tables.organization![0] as { name: string }).name = 'Changed';
    await expect(restore(file)).rejects.toThrow(/changed or damaged/);
  });
});
