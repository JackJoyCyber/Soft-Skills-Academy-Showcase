// Day 5 API: download all data, restore it into an empty database, and when the data was last
// saved elsewhere. Export and restore cover every team, so both are refused during a session (S3).
import { getPool, query } from './db.js';
import { HttpError, type ApiRequest, type ApiResult } from './http.js';
import { assertNoActiveSession, getActiveSession } from './scope.js';
import { BackupError, exportAll, importAll, totalRows } from './backup-core.js';
import { CONTENT_VERSION } from '../shared/generated/content.js';
import type { BackupStatus, TransferRecord } from '../shared/types.js';
import { lastHistoryChange } from './cohort.js';

function toHttp(e: unknown): never {
  if (e instanceof BackupError) {
    const status = e.code === 'not_empty' || e.code === 'newer_schema' ? 409 : 400;
    throw new HttpError(status, e.code, e.message);
  }
  throw e;
}

export async function downloadExport(_req: ApiRequest): Promise<ApiResult> {
  const pool = getPool();
  assertNoActiveSession(await getActiveSession(pool), 'export all teams’ data');
  const client = await pool.connect();
  try {
    const file = await exportAll(client, CONTENT_VERSION);
    await query(client, `insert into data_transfers (kind, rows, sha256) values ('download', $1, $2)`, [totalRows(file.checksums), file.sha256]);
    return { status: 200, body: file };
  } finally {
    client.release();
  }
}

export async function restoreExport(req: ApiRequest): Promise<ApiResult> {
  const pool = getPool();
  assertNoActiveSession(await getActiveSession(pool), 'restore data');
  const client = await pool.connect();
  try {
    return { status: 200, body: await importAll(client, req.body).catch(toHttp) };
  } finally {
    client.release();
  }
}

export async function backupStatus(_req: ApiRequest): Promise<ApiResult> {
  const rows = await query<{ kind: TransferRecord['kind']; at: Date; rows: number; sha256: string }>(
    getPool(),
    `select distinct on (kind) kind, at, rows, sha256 from data_transfers order by kind, at desc`,
  );
  const pick = (kind: TransferRecord['kind']): TransferRecord | null => {
    const r = rows.find((x) => x.kind === kind);
    return r ? { kind, at: r.at.toISOString(), rows: Number(r.rows), sha256: r.sha256 } : null;
  };
  const changed = await lastHistoryChange(getPool());
  const lastDownload = pick('download');
  const status: BackupStatus = {
    lastDownload,
    lastNightly: pick('nightly'),
    lastRestore: pick('restore'),
    lastReset: pick('reset'),
    lastChangeAt: changed?.toISOString() ?? null,
    resetReady: !changed || (!!lastDownload && Date.parse(lastDownload.at) >= changed.getTime()),
  };
  return { status: 200, body: status };
}
