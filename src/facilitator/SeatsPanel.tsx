// Admin → Learner seats: anonymous seats for studying alone. The facilitator adds a seat under a team; the
// app gives it a generated handle and look (never a name) and shows its sign-in code once. A lost code is
// replaced by a new one on the same seat. Changes wait until no session runs (the server checks too).
import { useCallback, useEffect, useState } from 'react';
import { api, ApiError } from '../api/client';
import { Button, Dialog } from '../components/Dialog';
import { HoldButton } from '../components/HoldButton';
import { paletteHex } from '../lib/content';
import { useStore } from '../store';
import type { SeatAdmin } from '../../shared/seats';
import { LookHead } from './TeamsPanel';

interface SeatsReply {
  seats: SeatAdmin[];
  courses: { id: string; title: string }[];
  maxPerTeam: number;
  seatId?: string;
  code?: string | null;
}

const learnUrl = () => `${window.location.origin}${window.location.pathname}#/learn`;
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

export function SeatsPanel({ disabled }: { disabled: boolean }) {
  const teams = useStore((s) => s.state!.teams);
  const session = useStore((s) => s.state!.session);
  const selectedTeamId = useStore((s) => s.selectedTeamId);
  const [data, setData] = useState<SeatsReply | null>(null);
  const [teamId, setTeamId] = useState(session?.teamId ?? selectedTeamId);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [shown, setShown] = useState<{ handle: string; code: string; fresh: boolean } | null>(null);
  // One id per add, kept until the answer arrives, so a retry after a lost answer adds the seat once.
  const [addId, setAddId] = useState(() => crypto.randomUUID());

  const load = useCallback(async () => {
    try {
      setData(await api<SeatsReply>('GET', '/api/seats'));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'The seats could not be read. Check the connection.');
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load, session?.id]);
  useEffect(() => {
    if (session) setTeamId(session.teamId);
  }, [session]);

  const team = teams.find((t) => t.id === teamId) ?? teams[0];
  const send = async (method: 'POST' | 'PUT', path: string, body: unknown, after?: (r: SeatsReply) => void) => {
    setError(null);
    setBusy(true);
    try {
      const r = await api<SeatsReply>(method, path, body);
      setData(r);
      after?.(r);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Not saved. Check the connection and try again.');
    } finally {
      setBusy(false);
    }
  };

  const add = () =>
    send('POST', `/api/teams/${team.id}/seats`, { id: addId }, (r) => {
      setAddId(crypto.randomUUID());
      const seat = r.seats.find((s) => s.id === r.seatId);
      if (seat && r.code) setShown({ handle: seat.handle, code: r.code, fresh: true });
    });
  const newCode = (seat: SeatAdmin) =>
    send('POST', `/api/seats/${seat.id}/code`, {}, (r) => {
      if (r.code) setShown({ handle: seat.handle, code: r.code, fresh: false });
    });

  const mine = (data?.seats ?? []).filter((s) => s.teamId === team.id);
  const active = mine.filter((s) => !s.removedAt);
  const removed = mine.filter((s) => s.removedAt);
  const full = !!data && active.length >= data.maxPerTeam;

  return (
    <div className="grid max-w-[1300px] grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_380px]" data-testid="seats-panel">
      <section className="rounded-2xl border border-white/10 bg-night-2 p-5">
        <h2 className="text-lg font-bold text-ink">Learner seats</h2>
        <p className="mt-1 text-sm text-ink-soft">
          A seat lets one person study a course alone, at their own pace. It has a generated handle and look, never a name, and its own points and character:
          nothing a seat earns is added to its team's points. {disabled ? 'Seats can be added and changed between sessions.' : ''}
        </p>
        <label className="mt-4 block text-sm text-ink-soft">
          Team
          <select
            className="focus-ring mt-1 block w-full max-w-[360px] rounded-lg border border-white/15 bg-night px-3 py-2 text-ink disabled:opacity-50"
            value={team.id}
            disabled={!!session}
            onChange={(e) => setTeamId(Number(e.target.value))}
            data-testid="seats-team"
          >
            {teams.map((t) => (
              <option key={t.id} value={t.id}>
                {t.teamName}
              </option>
            ))}
          </select>
        </label>

        {!data ? (
          <p className="mt-4 text-sm text-ink-soft">{error ?? 'Reading the seats…'}</p>
        ) : (
          <>
            <p className="mt-4 text-sm text-ink-soft" data-testid="seats-count">
              {active.length === 0 ? `${team.teamName} has no seats yet.` : `${active.length} of ${data.maxPerTeam} seats in ${team.teamName}.`}
            </p>
            <ul className="mt-2 space-y-3" data-testid="seats-list">
              {active.map((s) => (
                <SeatRow key={s.id} seat={s} accent={paletteHex(s.paletteKey)} courses={data.courses} disabled={disabled || busy} onNewCode={() => void newCode(s)} onRemove={() => void send('POST', `/api/seats/${s.id}/remove`, {})} onCourses={(ids) => void send('PUT', `/api/seats/${s.id}/courses`, { courses: ids })} />
              ))}
            </ul>
            <div className="mt-4 flex items-center gap-3">
              <Button variant="primary" disabled={disabled || busy || full} onClick={() => void add()} data-testid="seat-add">
                Add a seat to {team.teamName}
              </Button>
              {full && <span className="text-sm text-ink-soft">A team holds up to {data.maxPerTeam} seats.</span>}
            </div>
            {error && (
              <p className="mt-3 text-sm text-[#ffb4aa]" role="alert" data-testid="seats-error">
                {error}
              </p>
            )}
            {removed.length > 0 && (
              <div className="mt-6" data-testid="seats-removed">
                <h3 className="text-sm font-bold text-ink">Removed seats</h3>
                <p className="mt-1 text-sm text-ink-soft">These can no longer sign in. What they completed stays in the team's results.</p>
                <ul className="mt-2 space-y-1 text-sm text-ink-soft">
                  {removed.map((s) => (
                    <li key={s.id}>
                      {s.handle}: {s.progress.overall.done} completed, {s.progress.xp} XP, removed {day(s.removedAt!)}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}
      </section>

      <section className="rounded-2xl border border-white/10 bg-night-2 p-5 text-sm text-ink-soft" data-testid="seats-how">
        <h2 className="text-lg font-bold text-ink">How a seat signs in</h2>
        <ol className="mt-2 list-decimal space-y-2 pl-5">
          <li>
            Add a seat. Its sign-in code is shown <strong className="text-ink">once</strong>: pass it on to the person it is for. The app never asks who that is.
          </li>
          <li>
            They open <span className="break-all font-mono text-ink" data-testid="seats-link">{learnUrl()}</span> on a computer or phone and type the code.
          </li>
          <li>They see only their own seat: their courses, points and character, and the reference library.</li>
        </ol>
        <p className="mt-3">
          Lost code? <em>Hold for a new code</em> keeps the seat and everything it earned, and signs the old code out everywhere.
        </p>
        <p className="mt-3">Seats can study while a session runs, and several at once. Only the code is stored for sign-in, as a one-way hash, so it cannot be shown again.</p>
      </section>

      {shown && (
        <Dialog
          title={shown.fresh ? `Seat added: ${shown.handle}` : `New code for ${shown.handle}`}
          onCancel={() => setShown(null)}
          actions={
            <Button variant="primary" onClick={() => setShown(null)} data-testid="seat-code-done">
              I have passed it on
            </Button>
          }
        >
          <p className="text-ink-soft">This sign-in code is shown only now. Pass it on to the person this seat is for.</p>
          <p className="mt-4 select-all rounded-xl border border-white/15 bg-night px-4 py-4 text-center font-mono text-3xl font-bold tracking-widest text-ink" data-testid="seat-code">
            {shown.code}
          </p>
          <p className="mt-4 text-sm text-ink-soft">
            They sign in at <span className="break-all font-mono text-ink">{learnUrl()}</span>
          </p>
          {!shown.fresh && <p className="mt-2 text-sm text-ink-soft">The earlier code no longer works, and browsers signed in with it are signed out.</p>}
        </Dialog>
      )}
    </div>
  );
}

function SeatRow({ seat, accent, courses, disabled, onNewCode, onRemove, onCourses }: { seat: SeatAdmin; accent: string; courses: { id: string; title: string }[]; disabled: boolean; onNewCode: () => void; onRemove: () => void; onCourses: (ids: string[]) => void }) {
  const p = seat.progress;
  const toggle = (id: string) => onCourses(seat.courses.includes(id) ? seat.courses.filter((c) => c !== id) : [...seat.courses, id]);
  return (
    <li className="rounded-xl border border-white/10 bg-night p-3" data-testid="seat-row" data-handle={seat.handle}>
      <div className="flex items-center gap-3">
        <LookHead id={seat.characterId} accent={accent} size={44} />
        <div className="min-w-0 flex-1">
          <p className="font-bold text-ink" data-testid="seat-handle">
            {seat.handle}
          </p>
          <p className="text-sm text-ink-soft" data-testid="seat-progress">
            {p.overall.done} of {p.overall.total} completed · {p.xp} XP · Level {p.level} · {p.stageName}
          </p>
          <p className="text-sm text-ink-faint" data-testid="seat-status">
            {!seat.hasCode ? 'Needs a new code before it can sign in.' : seat.lastSignInAt ? `Last signed in ${day(seat.lastSignInAt)}.` : 'Has not signed in yet.'} Added {day(seat.createdAt)}.
          </p>
        </div>
        <div className="flex flex-col items-end gap-2">
          <HoldButton onConfirm={onNewCode} label={`Hold for a new code for ${seat.handle}`} disabled={disabled} testId="seat-new-code" className="rounded-lg border border-white/15 px-3 py-1.5 text-sm font-semibold text-ink">
            Hold for a new code
          </HoldButton>
          <HoldButton onConfirm={onRemove} label={`Hold to remove ${seat.handle}`} disabled={disabled} testId="seat-remove" className="rounded-lg border border-[#ffb4aa]/40 px-3 py-1.5 text-sm font-semibold text-[#ffb4aa]">
            Hold to remove
          </HoldButton>
        </div>
      </div>
      {courses.length > 0 && (
        <fieldset disabled={disabled} className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-ink-soft">
          <legend className="sr-only">Courses assigned to {seat.handle}</legend>
          <span>Courses:</span>
          {courses.map((c) => (
            <label key={c.id} className="flex items-center gap-1.5">
              <input type="checkbox" checked={seat.courses.includes(c.id)} onChange={() => toggle(c.id)} data-testid={`seat-course-${c.id}`} />
              {c.title}
            </label>
          ))}
        </fieldset>
      )}
    </li>
  );
}
