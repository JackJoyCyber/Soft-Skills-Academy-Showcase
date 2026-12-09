// Facilitator Mode: a simple history table for one team. Every attempt (original or replay) with
// its decisions (voided ones struck through, with the reason) and its ledger entries: the
// original proposal, any bonus, adjustment or void, side by side. Totals always come from the
// ledger. During a session only the session team can be opened (the server enforces this).
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { api, ApiError } from '../api/client';
import { WEEKS } from '../lib/content';
import { useIsFacilitator, useStore } from '../store';
import { useLesson } from '../lesson/store';
import { ratingLabel, RATING_COLOR } from '../lesson/LessonScreen';
import type { CorrectionRecord, HistoryAttempt, HistoryEvent, TeamCard, TeamHistory } from '../../shared/types';
import type { Rating } from '../../shared/schema';
import { ReasonDialog } from './ReasonDialog';
import { AwardEditor, blankAward } from './ApprovalForm';
import { HoldButton } from '../components/HoldButton';
import { CONTENT } from '../lib/content';
import { checkAward, isEmptyAward, REASON_MIN, type Award } from '../../shared/progression';
import { checkLessonCorrection, type LessonEarnings } from '../../shared/lessons';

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
  correction: 'Correction',
  void: 'Void',
};

/** `alwaysOpen`: in the Admin screen the history is the whole page, so there is no Show/Hide.
 *  `cleanup`: in Admin between sessions, runs that no longer count can be deleted (`onDownload` opens the Data tab). */
export function HistoryPanel({ team, canChange, alwaysOpen = false, cleanup }: { team: TeamCard; canChange: boolean; alwaysOpen?: boolean; cleanup?: { onDownload: () => void } }) {
  const [openState, setOpen] = useState(alwaysOpen);
  const open = alwaysOpen || openState;
  // Which correction form is open: a lesson's (its attempt id), the team's ('team'), or none.
  const [correcting, setCorrecting] = useState<string | null>(null);
  const [history, setHistory] = useState<TeamHistory | null>(null);
  const [error, setError] = useState<string | null>(null);
  const stateVersion = useStore((s) => s.state);
  const [voiding, setVoiding] = useState<{ id: string; label: string } | null>(null);
  const [retaking, setRetaking] = useState<HistoryAttempt | null>(null);
  const refreshState = useStore((s) => s.refreshState);
  const isFacilitator = useIsFacilitator();
  const canVoid = canChange && isFacilitator;
  const canClean = !!cleanup && isFacilitator;
  // Deleting runs needs a full download taken after the last change (like the reset): null while unknown.
  const [downloadReady, setDownloadReady] = useState<boolean | null>(null);
  const [cleanMsg, setCleanMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const [cleaning, setCleaning] = useState(false);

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

  useEffect(() => {
    if (!open || !canClean) return;
    void api<{ resetReady: boolean }>('GET', '/api/backups')
      .then((b) => setDownloadReady(b.resetReady))
      .catch(() => setDownloadReady(null));
  }, [open, canClean, stateVersion]);

  const removable = canClean && history ? history.attempts.filter((a) => a.removable) : [];
  const deleteRuns = async (ids: string[]) => {
    setCleaning(true);
    setCleanMsg(null);
    try {
      const r = await api<{ deleted: number }>('POST', `/api/teams/${team.id}/runs/delete`, { ids });
      setCleanMsg({ text: r.deleted === 1 ? 'Deleted 1 run. The team’s totals are unchanged.' : `Deleted ${r.deleted} runs. The team’s totals are unchanged.`, ok: true });
      await load();
      await refreshState();
    } catch (e) {
      setCleanMsg({ text: e instanceof ApiError ? e.message : 'The runs could not be deleted. Check the connection.', ok: false });
    } finally {
      setCleaning(false);
    }
  };

  const p = team.progress;
  return (
    <section className="rounded-2xl border border-white/10 bg-night-2 p-5" data-testid="history-panel">
      {alwaysOpen ? (
        <h2 className="text-lg font-bold text-ink">History · {team.teamName}</h2>
      ) : (
        <button type="button" className="flex w-full items-center justify-between text-left" onClick={() => setOpen(!open)} aria-expanded={open} data-testid="history-toggle">
          <h2 className="text-lg font-bold text-ink">History · {team.teamName}</h2>
          <span className="text-sm text-ink-soft">{open ? 'Hide' : 'Show'}</span>
        </button>
      )}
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
          {canClean && history && (
            <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3" data-testid="run-cleanup">
              <b className="text-ink">Clean up</b>
              <p className="mt-1">
                {removable.length === 0
                  ? 'No runs to delete. Practice runs, abandoned lessons and retaken first runs can be deleted here once they no longer count.'
                  : `${removable.length} ${removable.length === 1 ? 'run no longer counts' : 'runs no longer count'} (practice, abandoned or retaken). Deleting them tidies the history, results and downloads; ${team.teamName}’s XP, traits and abilities stay exactly the same. A retaken first run can go once its new run is completed.`}
              </p>
              {removable.length > 0 &&
                (downloadReady === false ? (
                  <p className="mt-2" data-testid="cleanup-download-first">
                    Download all data first, so nothing is lost.{' '}
                    <button type="button" className="focus-ring rounded px-1 font-semibold text-[#ffd27a] hover:bg-white/10" onClick={cleanup!.onDownload} data-testid="cleanup-download">
                      Open the Data tab ▸
                    </button>
                  </p>
                ) : (
                  <HoldButton
                    label={`Delete ${removable.length} ${removable.length === 1 ? 'run' : 'runs'} that no longer count`}
                    onConfirm={() => void deleteRuns(removable.map((a) => a.id))}
                    disabled={cleaning || downloadReady !== true}
                    testId="delete-all-runs"
                    className="mt-2 rounded-lg border border-white/15 bg-white/10 px-3 py-2 text-sm font-semibold text-ink hover:bg-white/15"
                  >
                    Hold to delete {removable.length === 1 ? 'it' : `all ${removable.length}`}
                  </HoldButton>
                ))}
              {cleanMsg && (
                <p className={`mt-2 ${cleanMsg.ok ? 'text-[#3fd39a]' : 'text-[#ffb4aa]'}`} role={cleanMsg.ok ? 'status' : 'alert'} data-testid="cleanup-message">
                  {cleanMsg.text}
                </p>
              )}
            </div>
          )}
          {history && history.attempts.length === 0 && <p>No lessons yet.</p>}
          {history?.attempts.map((a) => (
            <AttemptRow
              key={a.id}
              attempt={a}
              canChange={canVoid}
              onVoid={(id, label) => setVoiding({ id, label })}
              onRetake={canVoid && a.kind === 'original' && a.status === 'completed' && a.approvedAt ? () => setRetaking(a) : null}
              onDelete={a.removable && canClean && downloadReady === true && !cleaning ? () => void deleteRuns([a.id]) : null}
              corrections={history.corrections.filter((c) => c.attemptId === a.id)}
              correction={
                canVoid && a.approvedAt && a.status === 'completed' ? (
                  correcting === a.id ? (
                    <CorrectionForm team={team} attemptId={a.id} earnings={a.earnings} onDone={() => setCorrecting(null)} onSaved={load} />
                  ) : (
                    <button
                      type="button"
                      className="focus-ring mt-2 rounded-lg px-2 py-1 text-xs text-ink-soft hover:bg-white/10 hover:text-ink"
                      onClick={() => setCorrecting(a.id)}
                      data-testid="correct-lesson"
                    >
                      Correct this lesson…
                    </button>
                  )
                ) : null
              }
            />
          ))}
          {history && (history.corrections.some((c) => !c.attemptId) || canVoid) && (
            <div data-testid="history-corrections">
              <h3 className="font-semibold text-ink">{history.attempts.length ? 'Other corrections' : 'Corrections'}</h3>
              <CorrectionList items={history.corrections.filter((c) => !c.attemptId)} empty="None. A correction changes XP or traits, with a private reason. To correct a lesson, use Correct this lesson… above." />
              {canVoid &&
                (correcting === 'team' ? (
                  <CorrectionForm team={team} attemptId={null} earnings={null} onDone={() => setCorrecting(null)} onSaved={load} />
                ) : (
                  <button type="button" className="focus-ring mt-2 rounded-lg px-2 py-1 text-xs text-ink-soft hover:bg-white/10 hover:text-ink" onClick={() => setCorrecting('team')} data-testid="add-correction">
                    Add a correction…
                  </button>
                ))}
            </div>
          )}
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
          body="This decision stops counting. If the lesson was already completed, an offsetting entry removes what it earned; the original stays in the history."
          confirmLabel="Void decision"
          placeholder="e.g. The team asked to redo this decision"
          onConfirm={async (reason) => {
            await useLesson.getState().voidDecision(voiding.id, reason);
            await load();
          }}
          onClose={() => setVoiding(null)}
        />
      )}
      {retaking && (
        <ReasonDialog
          title={`Retake Week ${retaking.week}?`}
          body={`Everything this lesson earned stops counting (offsetting entries; its answers stay in the history) and its ${WEEKS.find((w) => w.week === retaking.week)?.ability ?? 'ability'} emblem leaves the office until the retake is completed. The week opens to be played again from the start, scored afresh; an unfinished practice run of it closes. Later weeks stay open.`}
          confirmLabel="Set it to be retaken"
          placeholder="e.g. The team was missing half its members"
          onConfirm={async (reason) => {
            await api('POST', `/api/attempts/${retaking.id}/retake`, { reason });
            const lesson = useLesson.getState();
            // The lesson store may hold this lesson or a practice run of it that the retake closed.
            if (lesson.teamId != null && lesson.attempt?.week === retaking.week) await lesson.load(lesson.teamId);
            await refreshState();
            await load();
          }}
          onClose={() => setRetaking(null)}
        />
      )}
    </section>
  );
}

function AttemptRow({
  attempt: a,
  canChange,
  onVoid,
  onRetake,
  onDelete,
  corrections,
  correction,
}: {
  attempt: HistoryAttempt;
  canChange: boolean;
  onVoid: (id: string, label: string) => void;
  onRetake: (() => void) | null;
  onDelete: (() => void) | null;
  corrections: CorrectionRecord[];
  correction: ReactNode;
}) {
  const week = WEEKS.find((w) => w.week === a.week);
  const voided = new Set(a.events.filter((e) => e.kind === 'void').map((e) => e.refEventId));
  const counted = a.events.filter((e) => e.kind !== 'void' && !voided.has(e.id));
  const xp = counted.reduce((s, e) => s + e.xp, 0);
  const status =
    a.status === 'abandoned' ? 'Abandoned' : a.status === 'retaken' ? 'Retaken' : a.status === 'active' ? 'In progress' : a.approvedAt ? 'Completed' : 'Completed (added at the next session)';
  return (
    <div className="rounded-xl border border-white/10 p-3" data-testid="history-attempt" data-kind={a.kind} data-status={status}>
      <div className="flex items-baseline justify-between gap-2">
        <b className="text-ink">
          Week {a.week} · {week?.skill} {a.kind === 'replay' && <span className="font-normal text-ink-soft">(replay, practice)</span>}
        </b>
        <span className={a.status === 'abandoned' || a.status === 'retaken' ? 'text-ink-faint' : a.approvedAt ? 'text-[#3fd39a]' : 'text-[#ffd27a]'}>{status}</span>
      </div>
      <div className="text-xs text-ink-faint">
        Started {date(a.startedAt)} · completed {date(a.completedAt)}
        {a.decisionCount < 4 && <span data-testid="history-older-run"> · {a.decisionCount} decisions (played before lessons had four)</span>}
      </div>
      {a.abandonReason && <div className="mt-1 text-xs">Reason: <i>{a.abandonReason}</i></div>}
      {a.status === 'retaken' && (
        <div className="mt-1 text-xs" data-testid="history-retaken">
          Set aside {date(a.retakenAt)} to be retaken (this first run is kept as history and no longer counts) · <i>{a.retakeReason}</i>
        </div>
      )}
      {a.redoPending.length > 0 && (
        <div className="mt-1 rounded-lg bg-[#ffd27a]/10 px-2 py-1 text-xs text-[#ffd27a]" data-testid="history-redo">
          {a.redoPending.map((k) => `Decision ${k.slice(1)}`).join(', ')} to answer again: in the team's next training session, open Week {a.week} in the office and choose{' '}
          <b>Answer the voided decision again</b>.
        </div>
      )}
      <table className="mt-2 w-full text-xs">
        <tbody>
          {a.decisions.map((d) => (
            <tr key={d.id} className="border-t border-white/5" data-testid="history-decision" data-voided={!!d.voided}>
              <td className={`py-1 ${d.voided ? 'line-through text-ink-faint' : ''}`}>
                D{d.decisionKey.slice(1)} · {d.choiceKey} · <span style={{ color: RATING_COLOR[d.rating as Rating] }}>{ratingLabel(d.rating as Rating)}</span>
              </td>
              <td className={`py-1 text-right tabular-nums ${d.voided ? 'line-through text-ink-faint' : ''}`}>{a.kind === 'replay' ? `(${d.xp} XP practice)` : `${d.xp} XP`}</td>
              <td className="py-1 pl-2 text-right">
                {d.voided ? (
                  <i title={date(d.voided.at)}>void: {d.voided.reason}</i>
                ) : (
                  canChange &&
                  a.status !== 'abandoned' &&
                  a.status !== 'retaken' && (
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
              <tr key={e.id} className={`border-t border-white/5 ${voided.has(e.id) ? 'line-through text-ink-faint' : ''}`}>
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
      {corrections.length > 0 && (
        <div className="mt-2" data-testid="lesson-corrections">
          <div className="text-xs font-semibold text-ink">Corrections to this lesson</div>
          <CorrectionList items={corrections} />
        </div>
      )}
      {correction}
      {onRetake && (
        <button type="button" className="focus-ring mt-2 ml-2 rounded-lg px-2 py-1 text-xs text-ink-soft hover:bg-white/10 hover:text-ink" onClick={onRetake} data-testid="retake-lesson">
          Retake this lesson…
        </button>
      )}
      {onDelete && (
        <HoldButton
          label={`Delete this Week ${a.week} run`}
          onConfirm={onDelete}
          testId="delete-run"
          className="mt-2 rounded-lg px-2 py-1 text-xs text-ink-soft hover:bg-white/10 hover:text-ink"
        >
          Hold to delete this run
        </HoldButton>
      )}
    </div>
  );
}

function CorrectionList({ items, empty }: { items: CorrectionRecord[]; empty?: string }) {
  if (!items.length) return empty ? <p className="text-xs text-ink-faint">{empty}</p> : null;
  return (
    <ul className="mt-1 space-y-0.5 text-xs">
      {items.map((c) => (
        <li key={c.id} data-testid="history-correction">
          {date(c.at)} · <b className="text-ink">{signed(c.xp)} XP</b>
          {traitText(c.traits) ? ` · ${traitText(c.traits)}` : ''} · <i>{c.reason}</i>
        </li>
      ))}
    </ul>
  );
}

/** A correction, to one lesson (attemptId) or to the team's record. Saved during the team's session
 *  (a training session or one opened for corrections). */
function CorrectionForm({ team, attemptId, earnings, onDone, onSaved }: { team: TeamCard; attemptId: string | null; earnings: LessonEarnings | null; onDone: () => void; onSaved: () => Promise<void> }) {
  const refreshState = useStore((s) => s.refreshState);
  const [draft, setDraft] = useState<Award>(blankAward);
  const [error, setError] = useState<string | null>(null);
  // One id per correction until it is confirmed (or cancelled): a retry after a lost answer is the
  // same write, so the server adds it once. The form is new each time it opens, so is the id.
  const [writeId] = useState(() => crypto.randomUUID());
  const problem = isEmptyAward(draft)
    ? 'Enter XP or trait points.'
    : // The lesson's limit first: it says why the numbers can't be saved, before asking for a reason.
      (earnings && checkLessonCorrection(earnings, draft)) ??
      checkAward(CONTENT.progression, 'adjustment', draft)?.replace('The adjustment', 'The correction') ??
      (draft.reason.trim().length < REASON_MIN ? 'Give a short reason.' : null);

  const save = async () => {
    setError(null);
    try {
      await api('POST', `/api/teams/${team.id}/corrections`, { id: writeId, xp: draft.xp, traits: draft.traits, reason: draft.reason.trim(), attemptId });
      onDone();
      await refreshState();
      await onSaved();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'No answer from the server. Check the connection and hold again: it is added only once.');
    }
  };

  return (
    <div className="mt-2 space-y-2 rounded-xl border border-[#ffd27a]/30 p-3" data-testid="correction-form">
      <div className="text-xs font-semibold text-ink">{attemptId ? 'Correct this lesson' : "Correct the team's record"}</div>
      {earnings && <LessonEarningsCard earnings={earnings} team={team} draft={draft} />}
      {attemptId && (
        <p className="text-xs text-ink-faint">
          An answer locked in by mistake? Void it above instead: the team answers it again at its next training session.
        </p>
      )}
      <AwardEditor
        kind="adjustment"
        idPrefix={attemptId ? `correction-${attemptId.slice(0, 8)}` : 'correction'}
        value={draft}
        onChange={setDraft}
        placeholder={attemptId ? 'e.g. Points owed for a strong discussion' : undefined}
      />
      {(problem || error) && (
        <p className="text-xs text-[#ffb4aa]" role="alert" data-testid="correction-problem">
          {error ?? problem}
        </p>
      )}
      <div className="flex items-center justify-between gap-2">
        <button type="button" className="focus-ring rounded-lg px-2 py-1 text-xs text-ink-soft hover:bg-white/10" onClick={onDone} data-testid="cancel-correction">
          Cancel
        </button>
        <HoldButton
          label="Save correction"
          onConfirm={() => {
            if (!problem) void save();
          }}
          testId="save-correction"
          className={`rounded-xl bg-[#ffd27a] px-3 py-2 text-xs font-semibold text-[#1a1404] ${problem ? 'pointer-events-none opacity-40' : ''}`}
        >
          Hold to save correction
        </HoldButton>
      </div>
    </div>
  );
}

const traitLabel = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/** Above the lesson correction form: what the lesson counts now, by source; the team's traits; where each trait scores. */
function LessonEarningsCard({ earnings: e, team, draft }: { earnings: LessonEarnings; team: TeamCard; draft: Award }) {
  const m = e.maxParts;
  const after = e.xp.total + draft.xp;
  const shown = TRAITS_ORDER.filter((t) => e.scoring.some((s) => s.trait === t) || (e.traits[t] ?? 0) !== 0 || (draft.traits[t] ?? 0) !== 0);
  return (
    <div className="space-y-2 rounded-xl border border-white/10 bg-white/[0.03] p-3 text-xs text-ink-soft" data-testid="correction-context">
      <div>
        <span className="font-semibold text-ink">This lesson counts {e.xp.total} XP</span>
        <span data-testid="earned-sources">
          {' '}
          · decisions {e.xp.decisions} · completion {e.xp.completion} · recovery {e.xp.recovery} · bonus {e.xp.bonus} · corrections {signedXp(e.xp.corrections)}
        </span>
        {draft.xp !== 0 && <span className="text-ink"> → {after} XP after this correction</span>}
      </div>
      <div data-testid="lesson-limit">
        A lesson stays between 0 and {e.max.xp} XP ({m.decisions} decisions × {m.perDecision}, completion {m.completion}
        {m.recovery ? `, recovery ${m.recovery}` : ''}, bonus room {m.bonusRoom}); each trait between 0 and what the lesson can give.
      </div>
      <table className="w-full text-left" data-testid="trait-sources">
        <thead className="text-ink-faint">
          <tr>
            <th className="py-0.5 font-normal">Trait</th>
            <th className="py-0.5 text-right font-normal">Team now</th>
            <th className="py-0.5 text-right font-normal">This lesson</th>
            <th className="py-0.5 pl-2 font-normal">Scored here by</th>
          </tr>
        </thead>
        <tbody>
          {shown.map((t) => (
            <tr key={t} className="border-t border-white/5">
              <td className="py-0.5 text-ink">{traitLabel(t)}</td>
              <td className="py-0.5 text-right tabular-nums">{team.progress?.traits[t] ?? '—'}</td>
              <td className="py-0.5 text-right tabular-nums">
                {e.traits[t] ?? 0}
                <span className="text-ink-faint"> / {e.max.traits[t] ?? 0}</span>
              </td>
              <td className="py-0.5 pl-2">{e.scoring.find((s) => s.trait === t)?.from.join(', ') ?? 'bonus only'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="text-ink-faint">Other traits score here only through a bonus (up to {CONTENT.progression.bonus.maxTraitPoints} points).</div>
    </div>
  );
}

const TRAITS_ORDER = CONTENT.progression.traits;
const signedXp = (n: number) => (n > 0 ? `+${n}` : String(n));
