// Day 5: export of all data, and a restore that is checked table by table before it commits.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import pg from 'pg';
import { TEST_DB, call, resetDb, setupAndSignIn, sql, uuid, asLegacyRun } from './helpers.js';
import { closePool } from '../server/db.js';
import { canonical, compareExports, exportAll, exportFileName, importAll, verifyExport, type ExportFile } from '../server/backup-core.js';
import { mkdtempSync, readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { filesToPrune, recordBackup, runBackup } from '../scripts/backup-job.js';
import { readMigrations } from '../scripts/migrate.js';
import type { BackupStatus, TeamCard, TeamHistory, TeamLessonState } from '../shared/types.js';

afterAll(closePool);

let cookie: string;
const start = (teamId: number) => call('POST', '/api/session/start', { id: uuid(), teamId }, cookie);
const end = () => call('POST', '/api/session/end', {}, cookie);
const state = (r: { body?: unknown }) => r.body as TeamLessonState;
const team = async (id: number) => ((await call('GET', `/api/teams/${id}`, undefined, cookie)).body as { team: TeamCard }).team;
const history = async (id: number) => (await call('GET', `/api/teams/${id}/history`, undefined, cookie)).body as TeamHistory;

async function play(teamId: number, week: number, picks: string[], replay = false) {
  const r = await call('POST', `/api/teams/${teamId}/attempts`, { id: uuid(), week, replay }, cookie);
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  const id = state(r).attempt!.id;
  if (picks.length === 3) await asLegacyRun(id); // a run from before four decisions per lesson
  for (const [i, k] of picks.entries()) expect((await call('POST', `/api/attempts/${id}/decisions`, { id: uuid(), decisionKey: `d${i + 1}`, choiceKey: k }, cookie)).status).toBe(200);
  expect((await call('POST', `/api/attempts/${id}/complete`, {}, cookie)).status).toBe(200);
  return id;
}

/** Two teams with completed lessons, a bonus, a correction, a void after completion answered again, a retake, an abandon, an unlock and a note. */
async function richData() {
  await call('PUT', '/api/teams/2/identity', { teamName: 'Team Peak', characterName: 'Theo', pronouns: { subject: 'he', object: 'him', possessive: 'his' }, paletteKey: 'mustard' }, cookie);
  await start(1);
  const a1 = await play(1, 1, ['B', 'A', 'C']);
  expect((await call('POST', `/api/attempts/${a1}/bonus`, { id: uuid(), xp: 10, traits: { empathy: 1 }, reason: 'Great discussion' }, cookie)).status).toBe(200);
  const a2 = await play(1, 2, ['C', 'A', 'D']);
  expect((await call('POST', '/api/teams/1/corrections', { id: uuid(), xp: -5, traits: {}, reason: 'Hint given on D2', attemptId: a2 }, cookie)).status).toBe(200);
  const d = (await history(1)).attempts.find((x) => x.id === a2)!.decisions[2];
  expect((await call('POST', `/api/decisions/${d.id}/void`, { reason: 'Team asked to redo D3' }, cookie)).status).toBe(200);
  // Answered again (migration 010: redo keys on the attempt).
  expect((await call('POST', '/api/teams/1/redo', { week: 2 }, cookie)).status).toBe(200);
  expect((await call('POST', `/api/attempts/${a2}/decisions`, { id: uuid(), decisionKey: 'd3', choiceKey: 'D' }, cookie)).status).toBe(200);
  await end();
  await start(2);
  const b1 = state(await call('POST', '/api/teams/2/attempts', { id: uuid(), week: 1 }, cookie)).attempt!.id;
  await call('POST', `/api/attempts/${b1}/abandon`, { reason: 'Ran out of time' }, cookie);
  // A lesson set aside to be retaken (migration 010).
  const b2 = await play(2, 1, ['A', 'A', 'A']);
  expect((await call('POST', `/api/attempts/${b2}/retake`, { reason: 'Played with half the team' }, cookie)).status).toBe(200);
  await call('POST', '/api/teams/2/unlocks', { week: 2, reason: 'Catching up later' }, cookie);
  await sql(`insert into notes (id, team_id, week, body) values ($1, 2, 1, 'Revisit the D2 discussion')`, [uuid()]);
  await end();
}

async function freshDatabase() {
  await closePool();
  await resetDb();
  cookie = await setupAndSignIn();
}

describe('export and restore', () => {
  beforeEach(async () => {
    await resetDb();
    cookie = await setupAndSignIn();
  });

  it('exports every table with checksums and no sign-in data, and records the download', async () => {
    await richData();
    const r = await call('GET', '/api/export', undefined, cookie);
    expect(r.status).toBe(200);
    const file = r.body as ExportFile;
    expect(file).toMatchObject({ format: 'ssa-export', version: 1, contentVersion: expect.any(String) });
    expect(file.migrations).toEqual(['001_init.sql', '002_approval.sql', '003_data_transfers.sql', '004_more_teams.sql', '005_reset.sql', '006_recovery.sql', '007_recovery_corrections.sql', '008_presenter.sql', '009_corrections.sql', '010_redo_retake.sql', '011_decision_count.sql', '012_academy.sql', '013_modules.sql', '014_growth.sql', '015_lockout_per_client.sql', '016_seats.sql']);
    expect(Object.keys(file.tables)).toEqual(['organization', 'departments', 'schools', 'teams', 'seats', 'training_sessions', 'lesson_unlocks', 'attempts', 'decisions', 'decision_voids', 'progression_events', 'notes', 'module_runs', 'module_answers', 'seat_runs', 'seat_answers']);
    expect(file.checksums.teams.rows).toBe(5);
    expect(file.checksums.attempts.rows).toBe(4);
    expect(file.checksums.decision_voids.rows).toBe(4); // Week 2's D3, and the retaken lesson's three answers
    { const ev = file.tables.progression_events; const voids = ev.filter((e) => e.kind === 'void'); expect(voids.map((v) => ev.find((e) => e.id === v.ref_event_id)!.kind).sort()).toEqual(['ability', 'completion', 'decision', 'decision', 'decision', 'decision', 'focus']); } // Week 2's D3; the retaken lesson's rows
    // Week 1 missed D2, then four strongest moves in a row: Week 2's approval won the step back.
    expect(file.tables.progression_events.filter((e) => e.kind === 'recovery').map((e) => e.xp)).toEqual([30]);
    expect(verifyExport(JSON.parse(JSON.stringify(file))).sha256).toBe(file.sha256);
    const text = JSON.stringify(file);
    expect(text).not.toMatch(/passphrase|scrypt|auth_sessions|login_failures/);
    expect(exportFileName(file)).toMatch(/^ssa-export-\d{4}-\d{2}-\d{2}T\d{4}Z\.json$/);
    expect((await call('GET', '/api/backups', undefined, cookie)).body).toMatchObject({
      lastDownload: { kind: 'download', rows: 1 + 1 + 2 + 5 + 2 + 1 + 4 + 10 + 4 + 29 + 1, sha256: file.sha256 },
      lastNightly: null,
      lastRestore: null,
    } satisfies Partial<Record<keyof BackupStatus, unknown>>);
  });

  it('restores into an empty database so that every table matches, and the app reads it back', async () => {
    await richData();
    const before = (await call('GET', '/api/export', undefined, cookie)).body as ExportFile;
    const team1 = await team(1);
    const hist1 = await history(1);

    await freshDatabase();
    const r = await call('POST', '/api/import', JSON.parse(JSON.stringify(before)), cookie);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toMatchObject({ ok: true, sha256: before.sha256, exportedAt: before.exportedAt });
    expect((r.body as { tables: { match: boolean }[] }).tables.every((t) => t.match)).toBe(true);

    const after = (await call('GET', '/api/export', undefined, cookie)).body as ExportFile;
    expect(compareExports(before, after).every((t) => t.match)).toBe(true);
    expect(canonical(after.tables)).toBe(canonical(before.tables));
    expect(await team(1)).toEqual(team1);
    expect(await history(1)).toEqual(hist1);
    expect((await team(2)).teamName).toBe('Team Peak');
    expect((await call('GET', '/api/backups', undefined, cookie)).body).toMatchObject({ lastRestore: { rows: 60, sha256: before.sha256 } });
    // The restored history is still add-only.
    await expect(sql('delete from progression_events')).rejects.toThrow(/add-only/);
  });

  it('refuses export and restore during a session (S3)', async () => {
    const file = (await call('GET', '/api/export', undefined, cookie)).body as ExportFile;
    await start(3);
    expect((await call('GET', '/api/export', undefined, cookie)).body).toMatchObject({ error: 'session_active' });
    const r = await call('POST', '/api/import', file, cookie);
    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ error: 'session_active' });
  });

  it('refuses a restore into a database that already has history, and changes nothing', async () => {
    await richData();
    const file = (await call('GET', '/api/export', undefined, cookie)).body as ExportFile;
    const r = await call('POST', '/api/import', file, cookie);
    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ error: 'not_empty' });
    expect((await sql('select count(*)::int as n from attempts'))[0].n).toBe(4);
  });

  it('refuses an edited, damaged or foreign file before writing anything', async () => {
    await richData();
    const file = (await call('GET', '/api/export', undefined, cookie)).body as ExportFile;
    await freshDatabase();
    const tampered = JSON.parse(JSON.stringify(file)) as ExportFile;
    (tampered.tables.progression_events[0] as { xp: number }).xp = 50;
    expect((await call('POST', '/api/import', tampered, cookie)).body).toMatchObject({ error: 'checksum_mismatch' });
    const dropped = JSON.parse(JSON.stringify(file)) as ExportFile;
    dropped.tables.decision_voids = [];
    expect((await call('POST', '/api/import', dropped, cookie)).body).toMatchObject({ error: 'checksum_mismatch' });
    expect((await call('POST', '/api/import', { hello: 'world' }, cookie)).body).toMatchObject({ error: 'invalid_file' });
    expect((await call('POST', '/api/import', { ...file, version: 2 }, cookie)).body).toMatchObject({ error: 'invalid_file' });
    const newer = { ...file, migrations: [...file.migrations, '099_future.sql'] };
    expect((await call('POST', '/api/import', newer, cookie)).body).toMatchObject({ error: 'newer_schema' });
    expect((await sql('select count(*)::int as n from attempts'))[0].n).toBe(0);
    // Signed out: refused.
    expect((await call('GET', '/api/export')).status).toBe(401);
    expect((await call('POST', '/api/import', file)).status).toBe(401);
  });

  it('restores a session that was still running at export time (nightly backup) as running', async () => {
    await start(4);
    await play(4, 1, ['A', 'B', 'C']);
    const src = new pg.Client({ connectionString: TEST_DB });
    await src.connect();
    const file = await exportAll(src, 'test');
    await src.end();
    expect(file.tables.training_sessions[0].ended_at).toBeNull();

    await freshDatabase();
    const dst = new pg.Client({ connectionString: TEST_DB });
    await dst.connect();
    try {
      const report = await importAll(dst, file);
      expect(report.tables.every((t) => t.match)).toBe(true);
    } finally {
      await dst.end();
    }
    expect((await sql('select team_id from training_sessions where ended_at is null'))[0].team_id).toBe(4);
    // The database rule holds again for the restored session.
    await expect(sql(`insert into notes (id, team_id, body) values ($1, 1, 'x')`, [uuid()])).rejects.toThrow(/not in the active training session/);
  });
});

describe('nightly backup job', () => {
  it('keeps 90 days of daily files and the newest 24 monthly files', () => {
    const today = new Date('2026-12-04T08:17:00Z');
    const daily = ['2026-09-04.json', '2026-09-05.json', '2026-09-06.json', '2026-12-03.json', 'README.md'];
    const monthly = Array.from({ length: 26 }, (_, i) => `${2024 + Math.floor((i + 9) / 12)}-${String(((i + 9) % 12) + 1).padStart(2, '0')}.json`);
    expect(filesToPrune(daily, monthly, today)).toEqual(['daily/2026-09-04.json', 'monthly/2024-10.json', 'monthly/2024-11.json']);
  });

  it('exports, passes the restore check, writes the daily and monthly files, and records the run', async () => {
    await resetDb();
    cookie = await setupAndSignIn();
    await richData();
    const checkDb = TEST_DB.replace(/\/[^/]+$/, '/ssa_test_check');
    await sql('drop database if exists ssa_test_check');
    await sql('create database ssa_test_check');
    const out = mkdtempSync(join(tmpdir(), 'ssa-backups-'));
    mkdirSync(join(out, 'daily'));
    writeFileSync(join(out, 'daily', '2026-08-01.json'), '{}');
    const lines: string[] = [];
    const file = await runBackup({ source: TEST_DB, check: checkDb, out, migrations: readMigrations(), contentVersion: 'test', now: new Date('2026-12-04T08:17:00Z'), log: (l) => lines.push(l) });
    expect(lines.join('\n')).toMatch(/Restore check passed/);
    expect(readdirSync(join(out, 'daily'))).toEqual(['2026-12-04.json']); // the August file was pruned
    expect(readdirSync(join(out, 'monthly'))).toEqual(['2026-12.json']);
    expect(verifyExport(JSON.parse(readFileSync(join(out, 'daily', '2026-12-04.json'), 'utf8'))).sha256).toBe(file.sha256);
    expect(await recordBackup({ source: TEST_DB, out })).toBe(true);
    // An app database that predates the backup log: the backup still counts, recording just reports false.
    await sql('drop database if exists ssa_test_old');
    await sql('create database ssa_test_old');
    expect(await recordBackup({ source: TEST_DB.replace(/\/[^/]+$/, '/ssa_test_old'), out })).toBe(false);
    await sql('drop database ssa_test_old');
    expect((await call('GET', '/api/backups', undefined, cookie)).body).toMatchObject({ lastNightly: { rows: 60, sha256: file.sha256 } });
    // A second run into a used check database fails loudly instead of passing.
    await expect(runBackup({ source: TEST_DB, check: checkDb, out, migrations: readMigrations(), contentVersion: 'test', log: () => undefined })).rejects.toThrow(/already holds learning history/);
    await sql('drop database ssa_test_check');
  });
});
