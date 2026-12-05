// Facilitator Mode: a simple history table for one team. Every attempt (original or replay) with
// its decisions (voided ones struck through, with the reason) and its ledger entries: the
// original proposal, any bonus, adjustment or void, side by side. Totals always come from the
// ledger. During a session only the session team can be opened (the server enforces this).
import { useCallback, useEffect, useState } from 'react';
import { api, ApiError } from '../api/client';
import { WEEKS } from '../lib/content';
import { useStore } from '../store';
import { useLesson } from '../lesson/store';
import { ratingLabel, RATING_COLOR } from '../lesson/LessonScreen';
import type { HistoryAttempt, HistoryEvent, TeamCard, TeamHistory } from '../../shared/types';
import type { Rating } from '../../shared/schema';
import { ReasonDialog } from './ReasonDialog';

const date = (iso: string | null) => (iso ? new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '–');
const signed = (n: number) => (n < 0 ? `−${Math.abs(n)}` : `+${n}`);
const traitText = (t: HistoryEvent['traits']) =>
  Object.entries(t)
    .filter(([, v]) => v)
    .map(([k, v]) => `${k} ${signed(v as number)}`)
    .join(', ');
const KIND_LABEL: Record<HistoryEvent['kind'], string> = {
  decision: 'Decision',
  completion: 'Completion',
  focus: 'Focus traits',
  ability: 'Ability',
  bonus: 'Bonus',
  adjustment: 'Adjustment',
  recovery: 'Back on pace (streak)',
  void: 'Void',
};

export function HistoryPanel({ team, canChange }: { team: TeamCard; canChange: boolean }) {
  const [open, setOpen] = useState(false);
  const [history, setHistory] = useState<TeamHistory | null>(null);
  const [error, setError] = useState<string | null>(null);
  const stateVersion = useStore((s) => s.state);
  const [voiding, setVoiding] = useState<{ id: string; label: string } | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setHistory(await api<TeamHistory>('GET', `/api/teams/${team.id}/history`));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'The history could not be loaded.');
    }
  }, [team.id]);

  useEffect(() => {
    if (open) void load();
  }, [open, load, stateVersion]);

  const p = team.progress;
  return (
    <section className="rounded-2xl border border-white/10 bg-night-2 p-5" data-testid="history-panel">
      <button type="button" className="flex w-full items-center justify-between text-left" onClick={() => setOpen(!open)} aria-expanded={open} data-testid="history-toggle">
        <h2 className="text-lg font-bold text-ink">History · {team.teamName}</h2>
        <span className="text-sm text-ink-soft">{open ? 'Hide' : 'Show'}</span>
      </button>
      {open && (
        <div className="mt-3 space-y-4 text-sm text-ink-soft">
          {p && (
            <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3" data-testid="history-totals">
              <b className="text-ink">
                Level {p.level} · {p.xp} XP · {p.stageName}
              </b>
              <div className="mt-1">{Object.entries(p.traits).map(([k, v]) => `${k} ${v}`).join(' · ')}</div>
              <div className="mt-1">Abilities: {p.abilities.length ? p.abilities.join(', ') : 'none yet'}</div>
            </div>
          )}
          {error && (
            <p className="text-[#ffb4aa]" role="alert">
              {error}
            </p>
          )}
          {history && history.attempts.length === 0 && <p>No lessons yet.</p>}
          {history?.attempts.map((a) => (
            <AttemptRow key={a.id} attempt={a} canChange={canChange} onVoid={(id, label) => setVoiding({ id, label })} />
          ))}
          {history && history.unlocks.length > 0 && (
            <div>
              <h3 className="font-semibold text-ink">Opened early</h3>
              <ul className="mt-1 space-y-0.5">
                {history.unlocks.map((u) => (
                  <li key={u.week}>
                    Week {u.week} · {date(u.at)} · <i>{u.reason ?? 'no reason recorded'}</i>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
      {voiding && (
        <ReasonDialog
          title={`Void ${voiding.label}?`}
          body="This decision stops counting. If the lesson was already approved, an offsetting entry removes what it earned; the original stays in the history."
          confirmLabel="Void decision"
          placeholder="e.g. The team asked to redo this decision"
          onConfirm={async (reason) => {
            await useLesson.getState().voidDecision(voiding.id, reason);
            await load();
          }}
          onClose={() => setVoiding(null)}
        />
      )}
    </section>
  );
}

function AttemptRow({ attempt: a, canChange, onVoid }: { attempt: HistoryAttempt; canChange: boolean; onVoid: (id: string, label: string) => void }) {
  const week = WEEKS.find((w) => w.week === a.week);
  const voided = new Set(a.events.filter((e) => e.kind === 'void').map((e) => e.refEventId));
  const counted = a.events.filter((e) => e.kind !== 'void' && !voided.has(e.id));
  const xp = counted.reduce((s, e) => s + e.xp, 0);
  const status = a.status === 'abandoned' ? 'Abandoned' : a.status === 'active' ? 'In progress' : a.approvedAt ? 'Approved' : 'Waiting for approval';
  return (
    <div className="rounded-xl border border-white/10 p-3" data-testid="history-attempt" data-kind={a.kind} data-status={status}>
      <div className="flex items-baseline justify-between gap-2">
        <b className="text-ink">
          Week {a.week} · {week?.skill} {a.kind === 'replay' && <span className="font-normal text-ink-soft">(replay, practice)</span>}
        </b>
        <span className={a.approvedAt ? 'text-[#3fd39a]' : a.status === 'abandoned' ? 'text-ink-faint' : 'text-[#ffd27a]'}>{status}</span>
      </div>
      <div className="text-xs text-ink-faint">
        Started {date(a.startedAt)} · completed {date(a.completedAt)} · approved {date(a.approvedAt)}
      </div>
      {a.abandonReason && <div className="mt-1 text-xs">Reason: <i>{a.abandonReason}</i></div>}
      <table className="mt-2 w-full text-xs">
        <tbody>
          {a.decisions.map((d) => (
            <tr key={d.id} className="border-t border-white/5" data-testid="history-decision" data-voided={!!d.voided}>
              <td className={`py-1 ${d.voided ? 'line-through opacity-60' : ''}`}>
                D{d.decisionKey.slice(1)} · {d.choiceKey} · <span style={{ color: RATING_COLOR[d.rating as Rating] }}>{ratingLabel(d.rating as Rating)}</span>
              </td>
              <td className={`py-1 text-right tabular-nums ${d.voided ? 'line-through opacity-60' : ''}`}>{a.kind === 'replay' ? `(${d.xp} XP practice)` : `${d.xp} XP`}</td>
              <td className="py-1 pl-2 text-right">
                {d.voided ? (
                  <i title={date(d.voided.at)}>void: {d.voided.reason}</i>
                ) : (
                  canChange &&
                  a.status !== 'abandoned' && (
                    <button type="button" className="rounded px-1.5 hover:bg-white/10 hover:text-ink" onClick={() => onVoid(d.id, `Week ${a.week}, decision ${d.decisionKey.slice(1)}`)} data-testid="history-void">
                      Void…
                    </button>
                  )
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {a.events.length > 0 && (
        <table className="mt-2 w-full text-xs" data-testid="history-ledger">
          <thead>
            <tr className="text-left text-ink-faint">
              <th className="font-normal">Ledger</th>
              <th className="text-right font-normal">XP</th>
              <th className="pl-2 font-normal">Traits / reason</th>
            </tr>
          </thead>
          <tbody>
            {a.events.map((e) => (
              <tr key={e.id} className={`border-t border-white/5 ${voided.has(e.id) ? 'line-through opacity-60' : ''}`}>
                <td className="py-1">{KIND_LABEL[e.kind]}{e.kind === 'ability' && e.ability ? `: ${e.ability}` : ''}</td>
                <td className="py-1 text-right tabular-nums">{e.kind === 'void' ? '' : signed(e.xp)}</td>
                <td className="py-1 pl-2">
                  {traitText(e.traits)}
                  {e.reason && (
                    <>
                      {traitText(e.traits) ? ' · ' : ''}
                      <i>{e.reason}</i>
                    </>
                  )}
                </td>
              </tr>
            ))}
            <tr className="border-t border-white/15 font-semibold text-ink">
              <td className="py-1">Counted</td>
              <td className="py-1 text-right tabular-nums">{signed(xp)}</td>
              <td />
            </tr>
          </tbody>
        </table>
      )}
    </div>
  );
}
