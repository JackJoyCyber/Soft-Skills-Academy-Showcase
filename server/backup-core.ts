// Export and restore of all learning data in one plain JSON file. Used by the API (download and
// restore in Facilitator Mode), scripts/restore.ts and the nightly backup job, so this file needs
// nothing but a Postgres client and node:crypto.
//
// The file holds every team's identity and history, and since migration 016 the learner seats (handle,
// look, courses) with their solo runs. It never holds the facilitator passphrase hash, a seat's sign-in
// code (seat_codes), sign-in sessions or failed-sign-in counts, and the app stores no personal data anyway.
// A restored seat therefore needs a new code from the facilitator before it can sign in.
//
// Each table carries a row count and a SHA-256 checksum of its rows in canonical form (keys
// sorted), so a damaged or edited file is refused, and a restore is compared table by table with
// the file before it is committed: a restore either matches exactly or changes nothing.
import { createHash } from 'node:crypto';

export const EXPORT_FORMAT = 'ssa-export';
export const EXPORT_VERSION = 1;

/** Tables in foreign-key order. Each is sorted by its primary key. */
export const EXPORT_TABLES = [
  // The organization's settings and departments (with their schools), since migration 012.
  ['organization', 'id'],
  ['departments', 'id'],
  ['schools', 'id'],
  ['teams', 'id'],
  // Learner seats (Academy Stage 4), since migration 016: identity only, never the sign-in code.
  ['seats', 'id'],
  ['training_sessions', 'id'],
  ['lesson_unlocks', 'id'],
  ['attempts', 'id'],
  ['decisions', 'id'],
  ['decision_voids', 'decision_id'],
  ['progression_events', 'id'],
  ['notes', 'id'],
  // Module runs and their answers (Academy Stage 2), since migration 013.
  ['module_runs', 'id'],
  ['module_answers', 'id'],
  // Solo runs and their answers (Academy Stage 4), since migration 016.
  ['seat_runs', 'id'],
  ['seat_answers', 'id'],
] as const;
export type ExportTable = (typeof EXPORT_TABLES)[number][0];
const TABLE_NAMES = EXPORT_TABLES.map(([t]) => t) as ExportTable[];
/** Settings an older export doesn't have (it came from before migration 012): the database keeps its own. */
export const OPTIONAL_SETTINGS = ['organization', 'departments', 'schools'] as const;
/** History an older export doesn't have (before migration 013): there was none. */
export const OPTIONAL_HISTORY = ['module_runs', 'module_answers', 'seat_runs', 'seat_answers'] as const;
/** Seats an older export doesn't have (before migration 016): there were none. */
export const OPTIONAL_SEATS = ['seats'] as const;
export const OPTIONAL_TABLES = [...OPTIONAL_SETTINGS, ...OPTIONAL_SEATS, ...OPTIONAL_HISTORY] as const;
export type OptionalTable = (typeof OPTIONAL_TABLES)[number];
type SettingsTable = (typeof OPTIONAL_SETTINGS)[number];
type RequiredTable = Exclude<ExportTable, OptionalTable>;
const isOptional = (t: string) => (OPTIONAL_TABLES as readonly string[]).includes(t);
/** Settings and identities a restore replaces; every other table must be empty before a restore. */
const SETTINGS_TABLES: ExportTable[] = [...OPTIONAL_SETTINGS, 'teams', ...OPTIONAL_SEATS];
const HISTORY_TABLES = TABLE_NAMES.filter((t) => !SETTINGS_TABLES.includes(t));
/** The tables a file (or a set of checksums) holds, in export order. */
const present = (obj: object) => TABLE_NAMES.filter((t) => t in obj);

export type ExportTables = Record<RequiredTable, Row[]> & Partial<Record<OptionalTable, Row[]>>;
export type ExportChecksums = Record<RequiredTable, Checksum> & Partial<Record<OptionalTable, Checksum>>;

type Row = Record<string, unknown>;
export interface Checksum {
  rows: number;
  sha256: string;
}
export interface ExportFile {
  format: typeof EXPORT_FORMAT;
  version: number;
  exportedAt: string;
  contentVersion: string;
  migrations: string[];
  note: string;
  tables: ExportTables;
  checksums: ExportChecksums;
  /** SHA-256 of the canonical checksums object: one fingerprint for the whole file. */
  sha256: string;
}
export interface TableReport {
  table: ExportTable;
  rows: number;
  match: boolean;
}
export interface RestoreReport {
  ok: true;
  exportedAt: string;
  sha256: string;
  rows: number;
  tables: TableReport[];
}

/** Anything that can run a query: pg.Client or a checked-out pg.PoolClient (not a Pool: transactions). */
export interface Queryable {
  query: (text: string, params?: unknown[]) => Promise<{ rows: Row[] }>;
}

export class BackupError extends Error {
  constructor(
    public code: 'invalid_file' | 'checksum_mismatch' | 'not_empty' | 'newer_schema' | 'verify_failed',
    message: string,
  ) {
    super(message);
  }
}

// ---------------------------------------------------------------------------
// Canonical form and checksums
// ---------------------------------------------------------------------------
export function canonical(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  const obj = value as Row;
  return `{${Object.keys(obj)
    .sort()
    .filter((k) => obj[k] !== undefined)
    .map((k) => `${JSON.stringify(k)}:${canonical(obj[k])}`)
    .join(',')}}`;
}

export const sha256 = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex');

/** Checksums of the tables given (an older export has fewer tables; its checksums stay as they were). */
export function checksumTables(tables: ExportTables): ExportChecksums {
  const all = tables as Record<ExportTable, Row[]>;
  return Object.fromEntries(present(tables).map((t) => [t, { rows: all[t].length, sha256: sha256(canonical(all[t])) }])) as ExportChecksums;
}

export const fileFingerprint = (checksums: ExportChecksums) => sha256(canonical(checksums));
export const totalRows = (checksums: ExportChecksums) => Object.values(checksums as Record<string, Checksum>).reduce((n, c) => n + c.rows, 0);

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------
async function readTables(db: Queryable): Promise<ExportTables> {
  const out = {} as Record<ExportTable, Row[]>;
  // EXPORT_TABLES order: the settings first. A database from before migration 012 (or 013) lacks the newer
  // tables (the nightly job can run before production is migrated): its export reads like an older export.
  for (const [table, key] of EXPORT_TABLES) {
    if (isOptional(table) && !(await db.query('select to_regclass($1) as t', [table])).rows[0].t) continue;
    const r = await db.query(`select coalesce(jsonb_agg(to_jsonb(t) order by t.${key}), '[]'::jsonb) as rows from ${table} t`);
    out[table] = r.rows[0].rows as Row[];
  }
  return out;
}

/** Keeps, per table, only the columns that appear in the file's rows. */
function projectOnto(read: ExportTables, like: ExportTables): ExportTables {
  const tables = read as Record<ExportTable, Row[]>;
  const out = {} as Record<ExportTable, Row[]>;
  for (const t of present(like)) {
    const keys = new Set((like as Record<ExportTable, Row[]>)[t].flatMap((r) => Object.keys(r)));
    out[t] = keys.size ? tables[t].map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => keys.has(k)))) : tables[t];
  }
  return out;
}

async function appliedMigrations(db: Queryable): Promise<string[]> {
  return (await db.query('select name from schema_migrations order by name')).rows.map((r) => String(r.name));
}

/** Reads every table in one consistent snapshot. Timestamps are written in UTC. */
export async function exportAll(db: Queryable, contentVersion: string, now = new Date()): Promise<ExportFile> {
  await db.query('begin isolation level repeatable read read only');
  try {
    await db.query("set local timezone to 'UTC'");
    const tables = await readTables(db);
    const migrations = await appliedMigrations(db);
    await db.query('commit');
    const checksums = checksumTables(tables);
    return {
      format: EXPORT_FORMAT,
      version: EXPORT_VERSION,
      exportedAt: now.toISOString(),
      contentVersion,
      migrations,
      note: 'Soft Skills Academy data export: team identities and learning history only. Plain JSON; keep it private.',
      tables,
      checksums,
      sha256: fileFingerprint(checksums),
    };
  } catch (e) {
    await db.query('rollback').catch(() => undefined);
    throw e;
  }
}

export function exportFileName(file: Pick<ExportFile, 'exportedAt'>) {
  return `ssa-export-${file.exportedAt.slice(0, 16).replace(/:/g, '')}Z.json`;
}

// ---------------------------------------------------------------------------
// Checking a file
// ---------------------------------------------------------------------------
/** Checks the shape and every checksum. Throws BackupError; returns the typed file. */
export function verifyExport(data: unknown): ExportFile {
  const bad = (msg: string): never => {
    throw new BackupError('invalid_file', msg);
  };
  if (!data || typeof data !== 'object') bad('This is not a Soft Skills Academy export file.');
  const f = data as Partial<ExportFile>;
  if (f.format !== EXPORT_FORMAT) bad('This is not a Soft Skills Academy export file.');
  if (f.version !== EXPORT_VERSION) bad(`This export is format version ${String(f.version)}; this app reads version ${EXPORT_VERSION}.`);
  if (typeof f.exportedAt !== 'string' || Number.isNaN(Date.parse(f.exportedAt))) bad('The export date is missing.');
  if (!Array.isArray(f.migrations) || !f.migrations.every((m) => typeof m === 'string')) bad('The schema list is missing.');
  if (!f.tables || typeof f.tables !== 'object' || !f.checksums || typeof f.checksums !== 'object') bad('The tables are missing.');
  const extra = Object.keys(f.tables!).filter((t) => !TABLE_NAMES.includes(t as ExportTable));
  if (extra.length) bad(`Unknown tables in the file: ${extra.join(', ')}.`);
  for (const t of TABLE_NAMES) {
    const rows = (f.tables as Record<string, unknown>)[t];
    if (rows === undefined && isOptional(t)) continue; // an export from before migration 012 or 013
    if (!Array.isArray(rows) || !rows.every((r) => r && typeof r === 'object' && !Array.isArray(r))) bad(`Table ${t} is missing or damaged.`);
  }
  const actual = checksumTables(f.tables as ExportTables) as Record<ExportTable, Checksum>;
  const claimed = f.checksums as Partial<Record<ExportTable, Checksum>>;
  const wrong = TABLE_NAMES.filter((t) => (t in actual || t in claimed) && (claimed[t]?.rows !== actual[t]?.rows || claimed[t]?.sha256 !== actual[t]?.sha256));
  if (wrong.length) {
    throw new BackupError('checksum_mismatch', `The file was changed or damaged after it was exported (${wrong.join(', ')} ${wrong.length === 1 ? 'does' : 'do'} not match its checksum).`);
  }
  if (f.sha256 !== fileFingerprint(actual as ExportChecksums)) throw new BackupError('checksum_mismatch', 'The file fingerprint does not match its tables.');
  return f as ExportFile;
}

/** Compares two exports table by table (row count and checksum). */
/** Compares two exports table by table (row count and checksum), over the tables the first one holds. */
export function compareExports(a: Pick<ExportFile, 'checksums'>, b: Pick<ExportFile, 'checksums'>): TableReport[] {
  const x = a.checksums as Record<ExportTable, Checksum>;
  const y = b.checksums as Partial<Record<ExportTable, Checksum>>;
  return present(x).map((t) => ({
    table: t,
    rows: x[t].rows,
    match: x[t].rows === y[t]?.rows && x[t].sha256 === y[t]?.sha256,
  }));
}

// ---------------------------------------------------------------------------
// Restore
// ---------------------------------------------------------------------------
const ident = (name: string) => `"${name.replace(/"/g, '""')}"`;

async function hasFunction(db: Queryable, name: string): Promise<boolean> {
  const { rows } = await db.query(`select exists (select 1 from pg_proc where proname = $1) as ok`, [name]);
  return (rows[0] as { ok?: boolean } | undefined)?.ok === true;
}

async function columnsOf(db: Queryable, table: string): Promise<string[]> {
  const r = await db.query(
    `select column_name from information_schema.columns where table_schema = current_schema() and table_name = $1 order by ordinal_position`,
    [table],
  );
  return r.rows.map((x) => String(x.column_name));
}

async function insertRows(db: Queryable, table: ExportTable, rows: Row[]) {
  if (!rows.length) return;
  const cols = await columnsOf(db, table);
  const keys = new Set(rows.flatMap((r) => Object.keys(r)));
  const unknown = [...keys].filter((k) => !cols.includes(k));
  if (unknown.length) throw new BackupError('newer_schema', `Table ${table} has columns this database does not know (${unknown.join(', ')}). Update the app first.`);
  const list = cols.filter((c) => keys.has(c)).map(ident).join(', ');
  await db.query(`insert into ${table} (${list}) select ${list} from jsonb_populate_recordset(null::${table}, $1::jsonb)`, [JSON.stringify(rows)]);
}

/**
 * Replaces a settings table with the file's rows: inserts or updates each row by its key, then deletes the
 * rows the file doesn't have (a department's school goes with it; one the catalog's courses use stays, and
 * the restore then fails its check and changes nothing).
 */
async function replaceSettings(db: Queryable, table: SettingsTable, key: string, rows: Row[]) {
  const cols = await columnsOf(db, table);
  const keys = new Set(rows.flatMap((r) => Object.keys(r)));
  const unknown = [...keys].filter((k) => !cols.includes(k));
  if (unknown.length) throw new BackupError('newer_schema', `Table ${table} has columns this database does not know (${unknown.join(', ')}). Update the app first.`);
  await db.query(`delete from ${table} where not (${ident(key)}::text = any($1::text[]))`, [rows.map((r) => String(r[key]))]);
  if (!rows.length) return;
  const use = cols.filter((c) => keys.has(c));
  const list = use.map(ident).join(', ');
  const set = use.filter((c) => c !== key).map((c) => `${ident(c)} = excluded.${ident(c)}`).join(', ');
  await db.query(
    `insert into ${table} (${list}) select ${list} from jsonb_populate_recordset(null::${table}, $1::jsonb)
     on conflict (${ident(key)}) do ${set ? `update set ${set}` : 'nothing'}`,
    [JSON.stringify(rows)],
  );
}

/** Counts history rows: a restore only goes into a database with none. */
export async function historyRowCount(db: Queryable): Promise<number> {
  const r = await db.query(`select ${HISTORY_TABLES.map((t) => `(select count(*) from ${t})`).join(' + ')} as n`);
  return Number(r.rows[0].n);
}

/**
 * Restores a verified export into a database that has the schema (migrations applied) but no
 * history. Runs in one transaction: after inserting, it reads every table back and compares it
 * with the file; any difference rolls everything back. Records the restore in data_transfers.
 */
export async function importAll(db: Queryable, data: unknown): Promise<RestoreReport> {
  const file = verifyExport(data);
  await db.query('begin');
  try {
    await db.query("set local timezone to 'UTC'");
    // Nothing else may write while the restore runs.
    await db.query(`lock table ${TABLE_NAMES.join(', ')} in exclusive mode`);
    if ((await historyRowCount(db)) > 0) {
      throw new BackupError('not_empty', 'This database already holds learning history. Restore only into a new, empty database (for example a new Neon branch).');
    }
    const applied = new Set(await appliedMigrations(db));
    const missing = file.migrations.filter((m) => !applied.has(m));
    if (missing.length) throw new BackupError('newer_schema', `The export comes from a newer version of the app (${missing.join(', ')}). Update the app first.`);

    const t = file.tables;
    // With no history, the target's teams are only the seeded or edited identities: the file's
    // teams replace them all (teams added or removed since the migrations seeded five). Seats with no
    // runs go with them (their sign-in codes and sign-ins too); the file's seats come back below.
    await db.query('delete from seats');
    await db.query('delete from teams');
    // The organization's settings and departments (with their schools) are the file's. An export from
    // before migration 012 has none: this database keeps its own.
    for (const table of OPTIONAL_SETTINGS) {
      const rows = t[table];
      if (rows) await replaceSettings(db, table, 'id', rows);
    }
    await insertRows(db, 'teams', t.teams);
    // Teams from before departments (migration 012) get the first department, as the migration gave them.
    if (!t.teams.some((r) => 'department_id' in r)) {
      await db.query('update teams set department_id = (select id from departments order by position, created_at, id limit 1) where department_id is null');
    }
    // A session still running at export time is restored as running, but only after every other
    // row is in: while a session is active the database refuses other teams' rows.
    const running = t.training_sessions.filter((s) => s.ended_at === null).map((s) => s.id);
    await insertRows(db, 'seats', t.seats ?? []);
    await insertRows(db, 'training_sessions', t.training_sessions.map((s) => (s.ended_at === null ? { ...s, ended_at: file.exportedAt } : s)));
    await insertRows(db, 'lesson_unlocks', t.lesson_unlocks);
    await insertRows(db, 'attempts', t.attempts);
    await insertRows(db, 'decisions', t.decisions);
    await insertRows(db, 'decision_voids', t.decision_voids);
    await insertRows(db, 'progression_events', t.progression_events.filter((e) => e.kind !== 'void'));
    await insertRows(db, 'progression_events', t.progression_events.filter((e) => e.kind === 'void'));
    await insertRows(db, 'notes', t.notes);
    await insertRows(db, 'module_runs', t.module_runs ?? []);
    await insertRows(db, 'module_answers', t.module_answers ?? []);
    // Solo runs are written only by their own seat (migration 016); a restore puts back what the file holds.
    await db.query(`set local ssa.restore = 'on'`);
    await insertRows(db, 'seat_runs', t.seat_runs ?? []);
    await insertRows(db, 'seat_answers', t.seat_answers ?? []);
    await db.query(`set local ssa.restore = 'off'`);
    if (running.length) await db.query('update training_sessions set ended_at = null where id = any($1::uuid[])', [running]);
    // An export from before migration 014 has no stage floors or signature items: seed them as the
    // migration did (the stage each team showed then; the seeded schools' items).
    if (t.teams.length && !t.teams.some((r) => 'stage_floor' in r) && (await hasFunction(db, 'seed_stage_floors'))) await db.query('select seed_stage_floors()');
    if (t.schools?.length && !t.schools.some((r) => 'signature_icon' in r) && (await hasFunction(db, 'seed_school_signatures'))) await db.query('select seed_school_signatures()');

    // Compare only the columns the file has: an export from before a later migration added a
    // column (for example teams.archived_at) still verifies.
    const restored = checksumTables(projectOnto(await readTables(db), file.tables));
    const tables = compareExports(file, { checksums: restored });
    const wrong = tables.filter((x) => !x.match).map((x) => x.table);
    if (wrong.length) throw new BackupError('verify_failed', `After restoring, these tables did not match the file: ${wrong.join(', ')}. Nothing was changed.`);
    const rows = totalRows(file.checksums);
    await db.query(`insert into data_transfers (kind, rows, sha256) values ('restore', $1, $2)`, [rows, file.sha256]);
    await db.query('commit');
    return { ok: true, exportedAt: file.exportedAt, sha256: file.sha256, rows, tables };
  } catch (e) {
    await db.query('rollback').catch(() => undefined);
    throw e;
  }
}
