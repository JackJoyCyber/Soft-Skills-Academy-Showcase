// Export, check, restore and compare data files from the command line (the emergency runner and
// restore drills). The browser does the same in Facilitator Mode → Data.
//   npx tsx scripts/data.ts export [file]          all data from DATABASE_URL_UNPOOLED / DATABASE_URL
//   npx tsx scripts/data.ts verify <file>          check a file's checksums (no database needed)
//   npx tsx scripts/data.ts restore <file>         migrate the target, then restore into it (must be empty)
//   npx tsx scripts/data.ts compare <a> <b>        compare two files table by table
// --db <url> picks another database (for example a local restore-test database).
import { readFileSync, writeFileSync } from 'node:fs';
import pg from 'pg';
import { loadEnv, migrationUrl } from './env.js';
import { migrate } from './migrate.js';
import { BackupError, compareExports, exportAll, exportFileName, importAll, totalRows, verifyExport, type TableReport } from '../server/backup-core.js';
import { CONTENT_VERSION } from '../shared/generated/content.js';

loadEnv();
const args = process.argv.slice(2);
const dbFlag = args.indexOf('--db');
const dbUrl = dbFlag >= 0 ? args.splice(dbFlag, 2)[1] : migrationUrl();
const [command, a, b] = args;

function printReport(tables: TableReport[]) {
  for (const t of tables) console.log(`  ${t.match ? 'match   ' : 'MISMATCH'}  ${t.table.padEnd(20)} ${t.rows} rows`);
}

async function withClient<T>(fn: (c: pg.Client) => Promise<T>): Promise<T> {
  if (!dbUrl) throw new Error('No database: set DATABASE_URL_UNPOOLED / DATABASE_URL or pass --db <url>.');
  const c = new pg.Client({ connectionString: dbUrl });
  await c.connect();
  try {
    return await fn(c);
  } finally {
    await c.end();
  }
}

const read = (f: string) => JSON.parse(readFileSync(f, 'utf8')) as unknown;

async function main() {
  switch (command) {
    case 'export': {
      const file = await withClient((c) => exportAll(c, CONTENT_VERSION));
      const out = a ?? exportFileName(file);
      writeFileSync(out, JSON.stringify(file, null, 1));
      console.log(`Wrote ${out}: ${totalRows(file.checksums)} rows, fingerprint ${file.sha256.slice(0, 12)}`);
      return;
    }
    case 'verify': {
      const file = verifyExport(read(a));
      console.log(`OK: exported ${file.exportedAt}, ${totalRows(file.checksums)} rows, fingerprint ${file.sha256.slice(0, 12)}`);
      printReport(compareExports(file, file));
      return;
    }
    case 'restore': {
      if (!dbUrl) throw new Error('No database given.');
      await migrate(dbUrl, () => undefined);
      const report = await withClient((c) => importAll(c, read(a)));
      console.log(`Restored ${report.rows} rows from the export of ${report.exportedAt}; every table matches:`);
      printReport(report.tables);
      return;
    }
    case 'compare': {
      const report = compareExports(verifyExport(read(a)), verifyExport(read(b)));
      printReport(report);
      if (report.some((t) => !t.match)) process.exitCode = 1;
      return;
    }
    default:
      console.log('Usage: npx tsx scripts/data.ts export [file] | verify <file> | restore <file> | compare <a> <b>  [--db <url>]');
      process.exitCode = 2;
  }
}

main().catch((e) => {
  console.error(e instanceof BackupError ? `${e.code}: ${e.message}` : (e as Error).message);
  process.exit(1);
});
