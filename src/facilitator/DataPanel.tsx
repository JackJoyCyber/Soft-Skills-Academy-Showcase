// Facilitator Mode → Data: download all data as one plain JSON file, restore a file into an empty
// database (checked table by table before it is kept), and when the data was last saved elsewhere.
// Export and restore cover every team, so both wait until no session is running.
import { useEffect, useRef, useState } from 'react';
import { create } from 'zustand';
import { api, ApiError } from '../api/client';
import { whenIdle } from '../api/queue';
import { Button, Dialog } from '../components/Dialog';
import { HoldButton } from '../components/HoldButton';
import { useStore } from '../store';
import { resultsFileName, resultsToCsv, resultsToHtml } from '../../shared/results';
import type { AppState, BackupStatus, CohortResults, TransferRecord } from '../../shared/types';

/** Set when a session ends, so the panel offers that day's export. */
export const useExportPrompt = create<{ offer: boolean; setOffer: (v: boolean) => void }>((set) => ({ offer: false, setOffer: (offer) => set({ offer }) }));

const NIGHTLY_STALE_MS = 48 * 3600_000;
const MAX_FILE_BYTES = 4 * 1024 * 1024;

interface Checksums {
  [table: string]: { rows: number; sha256: string };
}
interface FileSummary {
  name: string;
  exportedAt: string;
  rows: number;
  data: unknown;
}
interface RestoreReport {
  exportedAt: string;
  rows: number;
  tables: { table: string; rows: number; match: boolean }[];
}

const when = (r: TransferRecord | null) => (r ? new Date(r.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : null);
const fileName = (exportedAt: string) => `ssa-export-${exportedAt.slice(0, 16).replace(/:/g, '')}Z.json`;

function saveFile(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function DataPanel() {
  const session = useStore((s) => s.state?.session ?? null);
  const refreshState = useStore((s) => s.refreshState);
  const setState = useStore((s) => s.setState);
  const { offer, setOffer } = useExportPrompt();
  const [status, setStatus] = useState<BackupStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, setPending] = useState<FileSummary | null>(null);
  const [report, setReport] = useState<RestoreReport | null>(null);
  const [resetOpen, setResetOpen] = useState(false);
  const [keepTeams, setKeepTeams] = useState<'keep' | 'defaults'>('keep');
  const input = useRef<HTMLInputElement>(null);

  const load = () =>
    api<BackupStatus>('GET', '/api/backups')
      .then(setStatus)
      .catch(() => undefined);
  useEffect(() => {
    void load();
  }, [session]);

  const download = async () => {
    setBusy(true);
    setMessage(null);
    try {
      await whenIdle(); // include every change still on its way to the server
      const file = await api<{ exportedAt: string; checksums: Checksums; sha256: string }>('GET', '/api/export');
      const blob = new Blob([JSON.stringify(file, null, 1)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName(file.exportedAt);
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      const rows = Object.values(file.checksums).reduce((n, c) => n + c.rows, 0);
      setMessage({ ok: true, text: `Downloaded ${a.download} (${rows} rows, fingerprint ${file.sha256.slice(0, 12)}). Keep it somewhere other than GitHub and Neon.` });
      setOffer(false);
      await load();
    } catch (e) {
      setMessage({ ok: false, text: e instanceof ApiError ? e.message : 'The export could not be downloaded. Check the connection.' });
    } finally {
      setBusy(false);
    }
  };

  const choose = async (f: File | undefined) => {
    if (input.current) input.current.value = '';
    if (!f) return;
    setMessage(null);
    setReport(null);
    if (f.size > MAX_FILE_BYTES) return setMessage({ ok: false, text: 'That file is larger than 4 MB, which is far more than an export of this app. Is it the right file?' });
    try {
      const data = JSON.parse(await f.text()) as { format?: string; exportedAt?: string; checksums?: Checksums };
      if (data.format !== 'ssa-export' || !data.exportedAt || !data.checksums) throw new Error();
      setPending({ name: f.name, exportedAt: data.exportedAt, rows: Object.values(data.checksums).reduce((n, c) => n + (c?.rows ?? 0), 0), data });
    } catch {
      setMessage({ ok: false, text: 'That is not a Soft Skills Academy export file.' });
    }
  };

  const restore = async () => {
    if (!pending) return;
    setBusy(true);
    try {
      const r = await api<RestoreReport>('POST', '/api/import', pending.data);
      setReport(r);
      setMessage({ ok: true, text: `Restored ${r.rows} rows from the export of ${new Date(r.exportedAt).toLocaleString()}. Every table matches the file.` });
      await refreshState();
      await load();
    } catch (e) {
      setMessage({ ok: false, text: e instanceof ApiError ? e.message : 'The restore could not be completed. Nothing was changed.' });
    } finally {
      setPending(null);
      setBusy(false);
    }
  };

  const downloadResults = async (ext: 'html' | 'csv') => {
    setBusy(true);
    setMessage(null);
    try {
      await whenIdle();
      const r = await api<CohortResults>('GET', '/api/results');
      const name = resultsFileName(r, ext);
      if (ext === 'html') saveFile(name, resultsToHtml(r), 'text/html');
      else saveFile(name, resultsToCsv(r), 'text/csv');
      setMessage({ ok: true, text: `Downloaded ${name} (${r.teams.length} team${r.teams.length === 1 ? '' : 's'}).${ext === 'html' ? ' Open it in a browser to read or print it.' : ''}` });
    } catch (e) {
      setMessage({ ok: false, text: e instanceof ApiError ? e.message : 'The results could not be downloaded. Check the connection.' });
    } finally {
      setBusy(false);
    }
  };

  const reset = async () => {
    setResetOpen(false);
    setBusy(true);
    setMessage(null);
    try {
      await whenIdle(); // a change still on its way must reach the server first (the server then refuses: export first)
      const r = await api<{ removedRows: number; state: AppState }>('POST', '/api/reset', { teams: keepTeams });
      setState(r.state);
      setMessage({
        ok: true,
        text: `Reset done: ${r.removedRows} history rows cleared. ${keepTeams === 'keep' ? 'The teams kept their names and looks' : 'The five starting teams are back'}, ready for the next group. The download you took can restore the previous group if ever needed.`,
      });
      await load();
    } catch (e) {
      setMessage({ ok: false, text: e instanceof ApiError ? e.message : 'The reset could not be completed. Nothing was changed.' });
      await load();
    } finally {
      setBusy(false);
    }
  };

  const nightlyStale = status?.lastNightly ? Date.now() - Date.parse(status.lastNightly.at) > NIGHTLY_STALE_MS : false;

  return (
    <section className="rounded-2xl border border-white/10 bg-night-2 p-5 text-sm" data-testid="data-panel">
      <h2 className="text-lg font-bold text-ink">Data</h2>
      {offer && !session && (
        <div className="mt-3 rounded-xl border border-[#ffd27a]/40 bg-[#ffd27a]/10 p-3 text-ink" data-testid="export-offer">
          Session ended. Download a copy of today's data and keep it somewhere other than GitHub and Neon.
        </div>
      )}
      <dl className="mt-3 space-y-1.5 text-ink-soft" data-testid="backup-status">
        <div className="flex justify-between gap-3">
          <dt>Last download</dt>
          <dd className="text-right text-ink" data-testid="last-download">
            {when(status?.lastDownload ?? null) ?? 'never'}
          </dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt>Last nightly backup</dt>
          <dd className={`text-right ${nightlyStale ? 'font-semibold text-[#ffd27a]' : 'text-ink'}`} data-testid="last-nightly" data-stale={nightlyStale || undefined}>
            {status?.lastNightly ? `${when(status.lastNightly)}${nightlyStale ? ' · over 48 hours ago' : ''}` : 'not set up yet'}
          </dd>
        </div>
        {status?.lastRestore && (
          <div className="flex justify-between gap-3">
            <dt>Last restore</dt>
            <dd className="text-right text-ink" data-testid="last-restore">
              {when(status.lastRestore)}
            </dd>
          </div>
        )}
      </dl>

      {session ? (
        <p className="mt-4 text-ink-soft" data-testid="data-locked">
          Export and restore include every team, so they open when the session ends.
        </p>
      ) : (
        <div className="mt-4 flex flex-wrap gap-2">
          <Button variant="primary" onClick={() => void download()} disabled={busy} data-testid="download-export">
            Download all data
          </Button>
          <Button variant="secondary" onClick={() => input.current?.click()} disabled={busy} data-testid="restore-choose">
            Restore from a file…
          </Button>
          <input ref={input} type="file" accept="application/json,.json" className="hidden" onChange={(e) => void choose(e.target.files?.[0])} data-testid="restore-file" />
        </div>
      )}

      {!session && (
        <div className="mt-5 border-t border-white/10 pt-4" data-testid="finish-group">
          <h3 className="font-bold text-ink">Finish this group</h3>
          <p className="mt-1 text-ink-soft">When a group of teams has finished, keep their results and clear the app for the next group.</p>
          <ol className="mt-3 space-y-3">
            <li>
              <div className="text-ink">1. Download the final results</div>
              <div className="mt-1.5 flex flex-wrap gap-2">
                <Button onClick={() => void downloadResults('html')} disabled={busy} data-testid="results-html">
                  Results report
                </Button>
                <Button onClick={() => void downloadResults('csv')} disabled={busy} data-testid="results-csv">
                  Results table (CSV)
                </Button>
              </div>
              <p className="mt-1 text-xs text-ink-faint">The report opens in any browser and prints or saves as PDF; the table opens in a spreadsheet.</p>
            </li>
            <li>
              <div className="text-ink">2. Download all data</div>
              <p className="mt-0.5 text-xs" data-testid="reset-backup-state">
                {status?.resetReady ? (
                  <span className="text-[#7fe0b6]">{status.lastChangeAt ? 'Done: the last download includes every change.' : 'Nothing saved yet, so there is nothing to back up.'}</span>
                ) : (
                  <span className="text-[#ffd27a]">Needed: use Download all data above. It is the copy that can bring this group back.</span>
                )}
              </p>
            </li>
            <li>
              <div className="text-ink">3. Reset for the next group</div>
              <div className="mt-1.5">
                <Button variant="secondary" onClick={() => setResetOpen(true)} disabled={busy || !status?.resetReady} data-testid="reset-open">
                  Reset the app…
                </Button>
              </div>
            </li>
          </ol>
          {status?.lastReset && <p className="mt-2 text-xs text-ink-faint" data-testid="last-reset">Last reset: {when(status.lastReset)}</p>}
        </div>
      )}

      {resetOpen && (
        <Dialog
          title="Reset the app for the next group?"
          onCancel={() => setResetOpen(false)}
          actions={
            <>
              <Button variant="primary" data-default onClick={() => setResetOpen(false)} data-testid="reset-cancel">
                Cancel
              </Button>
              <HoldButton label="Reset" onConfirm={() => void reset()} testId="reset-confirm" className="rounded-xl bg-[#ff8a7a] px-4 py-2.5 text-sm font-semibold text-[#1a0604]">
                Hold to reset
              </HoldButton>
            </>
          }
        >
          <p>This clears every lesson, decision, approval, note and session, and deletes removed teams. Your download from step 2 can restore all of it.</p>
          <fieldset className="mt-3 space-y-2" data-testid="reset-teams-choice">
            <legend className="sr-only">Teams after the reset</legend>
            <label className="flex items-start gap-2">
              <input type="radio" name="reset-teams" checked={keepTeams === 'keep'} onChange={() => setKeepTeams('keep')} data-testid="reset-keep" className="mt-1" />
              <span>
                <b className="text-ink">Keep the current teams</b>: same names and looks, progress back to zero.
              </span>
            </label>
            <label className="flex items-start gap-2">
              <input type="radio" name="reset-teams" checked={keepTeams === 'defaults'} onChange={() => setKeepTeams('defaults')} data-testid="reset-defaults" className="mt-1" />
              <span>
                <b className="text-ink">Start from the five starting teams</b>: Team Harbor, Summit, Ember, Grove and Comet.
              </span>
            </label>
          </fieldset>
        </Dialog>
      )}

      {message && (
        <p className={`mt-3 ${message.ok ? 'text-[#7fe0b6]' : 'text-[#ffb4aa]'}`} role={message.ok ? 'status' : 'alert'} data-testid="data-message">
          {message.text}
        </p>
      )}
      {report && (
        <table className="mt-3 w-full text-left text-xs text-ink-soft" data-testid="restore-report">
          <tbody>
            {report.tables.map((t) => (
              <tr key={t.table} className="border-t border-white/5">
                <td className="py-1">{t.table.replace(/_/g, ' ')}</td>
                <td className="py-1 text-right tabular-nums">{t.rows}</td>
                <td className={`py-1 pl-3 text-right ${t.match ? 'text-[#7fe0b6]' : 'text-[#ffb4aa]'}`}>{t.match ? 'matches' : 'different'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {pending && (
        <Dialog
          title="Restore this file?"
          onCancel={() => setPending(null)}
          actions={
            <>
              <Button variant="primary" data-default onClick={() => setPending(null)} data-testid="restore-cancel">
                Cancel
              </Button>
              <HoldButton label="Restore" onConfirm={() => void restore()} className="rounded-xl bg-[#ff8a7a] px-4 py-2.5 text-sm font-semibold text-[#1a0604]">
                Hold to restore
              </HoldButton>
            </>
          }
        >
          <p>
            <b className="text-ink">{pending.name}</b>: exported {new Date(pending.exportedAt).toLocaleString()}, {pending.rows} rows.
          </p>
          <p className="mt-3">
            A restore only goes into a new, empty database, such as a fresh Neon branch used for a restore test. If this database already holds learning history, nothing is changed. Every table is compared with the file before the
            restore is kept.
          </p>
        </Dialog>
      )}
    </section>
  );
}
