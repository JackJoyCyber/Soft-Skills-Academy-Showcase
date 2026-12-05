// The nightly backup, run by a scheduled GitHub Action in the private backups
// repository (see docs/runbooks/backup-and-restore.md). Bundled into one file with
// `npx tsx scripts/bundle-backup.ts`, which also embeds the migrations.
//
//   node backup.mjs run --out <repo dir>     export from SOURCE_DATABASE_URL, restore the export into
//                                            the empty CHECK_DATABASE_URL and compare every table,
//                                            then write daily/YYYY-MM-DD.json (+ monthly/YYYY-MM.json)
//                                            and prune old files. Fails if the restore check fails.
//   node backup.mjs record --out <repo dir>  after the files are pushed: note the backup in the app
//                                            (Facilitator Mode → Data shows the last nightly backup).
//
// Plain JSON, not encrypted (the repository is private). Keeps 90 daily files and 24 monthly files.
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';
import { migrateWith, type MigrationFile } from './migrate-core.js';
import { exportAll, importAll, totalRows, verifyExport, type ExportFile } from '../server/backup-core.js';

declare const __MIGRATIONS__: MigrationFile[] | undefined;
declare const __CONTENT_VERSION__: string | undefined;

export const KEEP_DAILY_DAYS = 90;
export const KEEP_MONTHLY = 24;

// Embedded by the bundler; tests pass their own.
const BUNDLED = {
  migrations: typeof __MIGRATIONS__ !== 'undefined' ? __MIGRATIONS__ : [],
  contentVersion: typeof __CONTENT_VERSION__ !== 'undefined' ? __CONTENT_VERSION__ : 'unbundled',
};

async function connect(url: string) {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  return c;
}

/** Files to delete: daily older than 90 days, monthly beyond the newest 24. */
export function filesToPrune(daily: string[], monthly: string[], today: Date): string[] {
  const cutoff = new Date(today.getTime() - KEEP_DAILY_DAYS * 86_400_000).toISOString().slice(0, 10);
  const oldDaily = daily.filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f) && f.slice(0, 10) < cutoff).map((f) => `daily/${f}`);
  const months = monthly.filter((f) => /^\d{4}-\d{2}\.json$/.test(f)).sort();
  const oldMonthly = months.slice(0, Math.max(0, months.length - KEEP_MONTHLY)).map((f) => `monthly/${f}`);
  return [...oldDaily, ...oldMonthly];
}

export interface BackupOptions {
  source: string;
  check: string;
  out: string;
  migrations?: MigrationFile[];
  contentVersion?: string;
  now?: Date;
  log?: (s: string) => void;
}

export async function runBackup(opts: BackupOptions) {
  const log = opts.log ?? console.log;
  const now = opts.now ?? new Date();
  const src = await connect(opts.source);
  let file: ExportFile;
  try {
    file = await exportAll(src, opts.contentVersion ?? BUNDLED.contentVersion, now);
  } finally {
    await src.end();
  }
  log(`Exported ${totalRows(file.checksums)} rows (fingerprint ${file.sha256.slice(0, 12)}).`);

  // Restore check: the export must restore into an empty database with every table matching.
  const migrations = opts.migrations ?? BUNDLED.migrations;
  if (!migrations.length) throw new Error('No migrations embedded: build the job with scripts/bundle-backup.ts.');
  await migrateWith(opts.check, migrations, () => undefined);
  const chk = await connect(opts.check);
  try {
    const report = await importAll(chk, JSON.parse(JSON.stringify(file)));
    log(`Restore check passed: ${report.tables.map((t) => `${t.table} ${t.rows}`).join(', ')}.`);
  } finally {
    await chk.end();
  }

  const day = now.toISOString().slice(0, 10);
  const text = JSON.stringify(file, null, 1) + '\n';
  mkdirSync(join(opts.out, 'daily'), { recursive: true });
  mkdirSync(join(opts.out, 'monthly'), { recursive: true });
  writeFileSync(join(opts.out, 'daily', `${day}.json`), text);
  const month = join(opts.out, 'monthly', `${day.slice(0, 7)}.json`);
  if (!existsSync(month)) writeFileSync(month, text); // the first backup of each month is kept for 24 months
  for (const f of filesToPrune(readdirSync(join(opts.out, 'daily')), readdirSync(join(opts.out, 'monthly')), now)) {
    rmSync(join(opts.out, f));
    log(`Pruned ${f}.`);
  }
  writeFileSync(join(opts.out, 'latest.json'), JSON.stringify({ file: `daily/${day}.json`, exportedAt: file.exportedAt, rows: totalRows(file.checksums), sha256: file.sha256 }, null, 1) + '\n');
  log(`Wrote daily/${day}.json.`);
  return file;
}

/** Notes the backup in the app. Returns false when the app's database is older than the job (its
 *  `data_transfers` table doesn't exist yet): the backup is saved either way, so that is a warning. */
export async function recordBackup(opts: { source: string; out: string }): Promise<boolean> {
  const latest = JSON.parse(readFileSync(join(opts.out, 'latest.json'), 'utf8')) as { file: string };
  const file = verifyExport(JSON.parse(readFileSync(join(opts.out, latest.file), 'utf8')));
  const c = await connect(opts.source);
  try {
    await c.query(`insert into data_transfers (kind, rows, sha256) values ('nightly', $1, $2)`, [totalRows(file.checksums), file.sha256]);
    return true;
  } catch (e) {
    if ((e as { code?: string }).code === '42P01') return false; // undefined_table
    throw e;
  } finally {
    await c.end();
  }
}

async function main() {
  const args = process.argv.slice(2);
  const outIdx = args.indexOf('--out');
  const out = outIdx >= 0 ? args[outIdx + 1] : '.';
  const source = process.env.SOURCE_DATABASE_URL;
  if (!source) {
    console.log('SOURCE_DATABASE_URL is not set yet: nothing to back up. Add it as a repository secret (see README).');
    return;
  }
  if (args[0] === 'run') {
    const check = process.env.CHECK_DATABASE_URL;
    if (!check) throw new Error('CHECK_DATABASE_URL (an empty throwaway database for the restore check) is not set.');
    await runBackup({ source, check, out });
  } else if (args[0] === 'record') {
    if (await recordBackup({ source, out })) console.log('Recorded the backup in the app.');
    else
      console.log(
        "::warning::The backup is saved, but the app's database can't record it yet: the app's latest version (with its backup log) isn't deployed to production. Merge the app's pull request; the next run records normally.",
      );
  } else {
    console.log('Usage: node backup.mjs run|record --out <dir>');
    process.exitCode = 2;
  }
}

const invoked = process.argv[1] ?? '';
if (/backup(-job)?\.(m?js|ts)$/.test(invoked)) {
  main().catch((e) => {
    console.error(`Backup failed: ${(e as Error).message}`);
    process.exit(1);
  });
}
