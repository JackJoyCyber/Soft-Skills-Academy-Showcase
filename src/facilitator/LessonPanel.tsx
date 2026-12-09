// Facilitator Mode only: the controls for the lesson on stage plus the private notes for the
// current step (facilitator prompts, answer key, rationale, workplace examples, debrief guidance).
// None of this text is ever drawn on the presentation stage.
import { useEffect, useState, type ReactNode } from 'react';
import { HoldButton } from '../components/HoldButton';
import { CONTENT_VERSION } from '../lib/content';
import { useIsFacilitator, useStore } from '../store';
import { lessonStatus, runAction } from '../lesson/controls';
import { UNDO_MS, useLesson } from '../lesson/store';
import { RATING_COLOR, ratingLabel } from '../lesson/LessonScreen';
import { choiceGrowth, fillTokens, findChoice, findDecision, parseStep, pathSteps, strongestChoice, teachIndex, type TokenTeam } from '../../shared/lessons';
import { TimingCard } from './TimingCard';
import { CONTENT } from '../lib/content';
import type { Choice, Decision, Lesson } from '../../shared/schema';
import { GrowthNote } from './ApprovalForm';
import { ReasonDialog } from './ReasonDialog';

const STEP_NAME: Record<string, string> = { intro: 'Hook: title and objectives', hook: 'Hook: scene and question', model: 'Model: what good sounds like', takeaway: 'Wrap: takeaway and commitment', summary: 'Summary' };
const PHASE_NAME = { present: 'discussion and lock-in', feedback: 'what happened and the reveal', debrief: 'debrief' } as const;

export function stepName(step: string) {
  const { decisionKey, phase } = parseStep(step);
  const t = teachIndex(step);
  if (t >= 0) return `Teach ${t + 1}`;
  return decisionKey && phase ? `Practice, decision ${decisionKey.slice(1)}: ${PHASE_NAME[phase]}` : (STEP_NAME[step] ?? step);
}

export function LessonPanel() {
  const l = useLesson();
  const setScreen = useStore((s) => s.setScreen);
  const [dialog, setDialog] = useState<'void' | 'abandon' | null>(null);
  const isFacilitator = useIsFacilitator();
  // Re-draw when the 5-second undo window closes (Undo gives way to Void).
  const [, redraw] = useState(0);
  useEffect(() => {
    if (!l.lastLock) return;
    const t = setTimeout(() => redraw((n) => n + 1), Math.max(0, l.lastLock.at + UNDO_MS + 50 - Date.now()));
    return () => clearTimeout(t);
  }, [l.lastLock]);
  const { lesson, attempt, progress, fingerprint } = l;
  const team = useStore((s) => (s.state?.session ? s.state.teams.find((t) => t.id === s.state!.session!.teamId) : undefined));
  if (!lesson || !attempt) {
    return (
      <section className="rounded-2xl border border-white/10 bg-night-2 p-5" data-testid="lesson-panel">
        <h2 className="text-lg font-bold text-ink">Lesson</h2>
        <p className="mt-2 text-sm text-ink-soft">No lesson in progress. Open the office and choose the team's next destination.</p>
      </section>
    );
  }
  const st = lessonStatus();
  const steps = pathSteps(lesson, attempt.redo, l.skipped.filter((x) => x !== progress.step));
  const index = steps.indexOf(progress.step as never);
  const btn = 'focus-ring rounded-xl border border-white/15 bg-white/8 px-3 py-2 text-sm font-semibold text-ink hover:bg-white/15 disabled:opacity-35';
  const hold = 'w-full rounded-xl bg-[#ffd27a] px-3 py-2.5 text-sm font-semibold text-[#1a1404]';

  return (
    <section className="rounded-2xl border border-amber/60 bg-night-2 p-5" data-testid="lesson-panel">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-ink">
            Week {lesson.week}: {lesson.title}
          </h2>
          <p className="text-sm text-ink-soft" data-testid="panel-step">
            Step {index + 1} of {steps.length} · {stepName(progress.step)}
          </p>
          {attempt.redo && (
            <p className="mt-1 text-sm text-[#ffd27a]" data-testid="panel-redo">
              Answering again: {attempt.redo.map((k) => `Decision ${k.slice(1)}`).join(', ')}. The lesson's other answers stand.
            </p>
          )}
          {attempt.redo && progress.step !== 'summary' && attempt.redo.every((k) => l.decisions.some((d) => d.decisionKey === k)) && (
            <button type="button" className="focus-ring mt-2 rounded-lg bg-[#ffd27a] px-3 py-1.5 text-sm font-semibold text-[#1a1404]" onClick={l.finishRedo} data-testid="panel-finish-redo">
              All answered: finish ▸
            </button>
          )}
        </div>
        <a href={`#/guide/${lesson.week}`} target="_blank" rel="noopener" className="focus-ring shrink-0 rounded-lg border border-white/15 px-2.5 py-1.5 text-xs font-semibold text-ink hover:bg-white/10" data-testid="open-guide">
          Guide ↗
        </a>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-2">
        <button type="button" className={btn} onClick={l.back} disabled={index <= 0} data-testid="panel-back">
          ← Back
        </button>
        <button type="button" className={btn} onClick={l.next} data-testid="panel-next">
          Next →
        </button>
      </div>
      <div className="mt-2 space-y-2">
        {st.phase === 'present' && (
          <HoldButton label="Lock in" onConfirm={() => runAction('lock')} className={`${hold} ${st.canLock ? '' : 'pointer-events-none opacity-40'}`}>
            {st.locked ? 'Locked in' : st.canLock ? `Hold to lock in ${progress.selected[st.decisionKey!]}` : 'Select the team’s answer (1–4)'}
          </HoldButton>
        )}
        {st.canUndo && (
          <button type="button" className={`${btn} w-full`} onClick={l.undo} data-testid="panel-undo">
            Undo lock-in (U)
          </button>
        )}
        {st.phase === 'feedback' && (
          <HoldButton label="Reveal the strongest move" onConfirm={() => runAction('reveal')} className={`${hold} ${st.canReveal ? '' : 'pointer-events-none opacity-40'}`}>
            {st.canReveal ? 'Hold to reveal the strongest move' : 'Strongest move revealed'}
          </HoldButton>
        )}
        {st.phase === 'feedback' && (
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className={btn} onClick={l.exploreNext} disabled={!st.canExplore} data-testid="panel-explore">
              Explore (E)
            </button>
            <button type="button" className={btn} onClick={l.toggleTimer}>
              Timer (T)
            </button>
          </div>
        )}
        {st.phase === 'present' && (
          <button type="button" className={`${btn} w-full`} onClick={l.toggleTimer} data-testid="panel-timer">
            {l.timer.running ? 'Stop timer (T)' : 'Start discussion timer (T)'}
          </button>
        )}
        {progress.step === 'takeaway' && (
          <HoldButton label="Complete lesson" onConfirm={() => runAction('complete')} className={`${hold} ${st.canComplete ? '' : 'pointer-events-none opacity-40'}`}>
            {attempt.status === 'completed' ? 'Completed: show summary' : 'Hold to complete the lesson'}
          </HoldButton>
        )}
        {progress.step === 'summary' && <GrowthNote />}
        {isFacilitator && (st.phase === 'feedback' || st.phase === 'debrief') && st.locked && !st.canUndo && attempt.status === 'active' && (
          <button type="button" className="focus-ring w-full rounded-lg px-2 py-1 text-left text-xs text-ink-faint hover:bg-white/10 hover:text-ink" onClick={() => setDialog('void')} data-testid="panel-void">
            Void this decision (with a reason) so it can be locked in again…
          </button>
        )}
      </div>
      {l.error && (
        <p className="mt-3 text-sm text-[#ffb4aa]" role="alert">
          {l.error}
        </p>
      )}

      {!attempt.redo && <TimingCard lesson={lesson} />}

      <div className="mt-5 border-t border-white/10 pt-4">
        <h3 className="text-xs font-bold uppercase tracking-[0.14em] text-amber">Script and private notes</h3>
        <div className="mt-2 space-y-3 text-sm text-ink-soft" data-testid="private-notes">
          <Notes lesson={team ? withTokens(lesson, team) : lesson} step={progress.step} />
        </div>
      </div>

      <div className="mt-4 flex items-center justify-between gap-2 text-xs text-ink-faint">
        <span>
          Lesson {fingerprint} · content {CONTENT_VERSION}
          {attempt.kind === 'replay' && ' · replay (practice)'}
        </span>
        <span className="flex gap-1">
          {isFacilitator && attempt.status === 'active' && (
            <button type="button" className="focus-ring rounded-lg px-2 py-1 hover:bg-white/10 hover:text-ink" onClick={() => setDialog('abandon')} data-testid="panel-abandon">
              Abandon…
            </button>
          )}
          <button type="button" className="focus-ring rounded-lg px-2 py-1 hover:bg-white/10 hover:text-ink" onClick={() => setScreen('office')} data-testid="panel-exit-lesson">
            Leave lesson (saved)
          </button>
        </span>
      </div>
      {dialog === 'void' && st.decisionKey && (
        <ReasonDialog
          title={`Void decision ${st.decisionKey.slice(1)}?`}
          body="The locked answer stops counting and the lesson goes back to this decision, so the team's answer can be locked in again. The original stays in the history with your reason."
          confirmLabel="Void decision"
          placeholder="e.g. Wrong answer locked in by mistake"
          onConfirm={(reason) => l.voidDecision(l.decisions.find((d) => d.decisionKey === st.decisionKey)!.id, reason)}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === 'abandon' && (
        <ReasonDialog
          title={`Abandon Week ${lesson.week}?`}
          body={attempt.kind === 'replay' ? 'The replay ends and nothing is recorded as earned.' : 'The lesson ends without awarding anything, and the week opens again for a fresh start. Its decisions stay in the history.'}
          confirmLabel="Abandon lesson"
          placeholder="e.g. Ran out of time; restarting next week"
          onConfirm={(reason) => l.abandon(reason)}
          onClose={() => setDialog(null)}
        />
      )}
    </section>
  );
}

/** The lesson with [Name], [Team] and the pronoun tokens filled in for the session's team (as on the stage). */
function withTokens(lesson: Lesson, team: TokenTeam): Lesson {
  const walk = (v: unknown): unknown =>
    typeof v === 'string' ? fillTokens(v, team) : Array.isArray(v) ? v.map(walk) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)])) : v;
  return walk(lesson) as Lesson;
}

function Notes({ lesson, step }: { lesson: Lesson; step: string }) {
  const decisions = useLesson((s) => s.decisions);
  const exploring = useLesson((s) => s.progress.exploring);
  const { decisionKey, phase } = parseStep(step);
  if (step === 'intro') {
    return (
      <>
        <Note title="Objectives">
          <ol className="list-decimal space-y-0.5 pl-4">
            {lesson.objectives.map((o) => (
              <li key={o}>{o}</li>
            ))}
          </ol>
        </Note>
        <Note title="Focus traits">{lesson.focusTraits.join(', ')}</Note>
        <Note title="Next: the Hook">Read the scene, then ask the room the question.</Note>
      </>
    );
  }
  if (step === 'hook') {
    return (
      <Script testId="script-hook">
        <Line k="Say">{lesson.hook.script.say}</Line>
        <Line k="Listen for">{lesson.hook.script.listenFor}</Line>
      </Script>
    );
  }
  const ti = teachIndex(step);
  if (ti >= 0 && lesson.teach[ti]) {
    const sc = lesson.teach[ti].script;
    return (
      <Script testId="script-teach" title={`Script · Teach ${ti + 1} of ${lesson.teach.length}${lesson.teach[ti].core ? '' : ' (optional)'}`}>
        <Line k="Talk track">{sc.talk}</Line>
        <Line k="Example">{sc.example}</Line>
        <Line k="Check">{sc.check}</Line>
      </Script>
    );
  }
  if (step === 'model') {
    const m = lesson.model;
    return (
      <Script testId="script-model" title={`Script · Model${m.core ? '' : ' (optional)'}`}>
        <Line k="Set up">{m.script.setup}</Line>
        <Line k="Read">{m.script.read}</Line>
        <div className="rounded-lg bg-white/[0.04] p-2">
          <div className="text-xs font-bold uppercase tracking-[0.1em] text-ink-faint">Read aloud</div>
          <ul className="mt-1 space-y-1">
            {m.lines.map((x, i) => (
              <li key={i}>
                {x.speaker && <b className="text-ink">{x.speaker}: </b>}
                {x.text}
              </li>
            ))}
          </ul>
        </div>
        <div>
          <b className="text-ink">Point out:</b>
          <ul className="mt-0.5 list-disc space-y-0.5 pl-4">
            {m.script.pointOut.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </div>
      </Script>
    );
  }
  if (step === 'takeaway') {
    return (
      <>
        <Script testId="script-wrap">
          <Line k="Say">{lesson.wrap.script.say}</Line>
          <Line k="Commitment round">{lesson.wrap.script.round}</Line>
          <Line k="Practice card">{lesson.wrap.script.card}</Line>
        </Script>
        <PracticeCardNote lesson={lesson} />
      </>
    );
  }
  if (decisionKey && phase) {
    const d = findDecision(lesson, decisionKey)!;
    const locked = decisions.find((r) => r.decisionKey === d.key);
    if (phase === 'present') {
      return (
        <>
          <Note title="Facilitator prompts">
            <ul className="list-disc space-y-1 pl-4">
              {d.facilitatorPrompts.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          </Note>
          <AnswerKey decision={d} />
        </>
      );
    }
    if (phase === 'feedback') {
      const chosen = locked ? findChoice(d, locked.choiceKey) : undefined;
      const shown = exploring ? findChoice(d, exploring) : chosen;
      const best = strongestChoice(d);
      return (
        <>
          {shown && <ChoiceNotes choice={shown} heading={exploring ? `Exploring ${shown.key}` : `Team chose ${shown.key}`} />}
          {shown && shown.key !== best.key && <ChoiceNotes choice={best} heading={`Strongest move ${best.key}`} />}
        </>
      );
    }
    return <Note title="Debrief guidance">{d.debriefGuidance}</Note>;
  }
  if (step === 'summary') {
    return (
      <Note title="Growth">
        Completing the lesson added its growth to the team's totals. You may add a discussion bonus here, with a reason. Reasons stay here and in the history; the stage only shows amounts. To fix a decision later, use Void… or Correct this lesson… in Admin → History &amp; corrections.
      </Note>
    );
  }
  return <p className="text-ink-faint">No private notes for this step.</p>;
}

function AnswerKey({ decision }: { decision: Decision }) {
  return (
    <Note title="Answer key">
      <ul className="space-y-1">
        {decision.choices.map((c) => {
          const g = choiceGrowth(CONTENT.progression, c);
          return (
            <li key={c.key} className="flex items-center justify-between gap-2">
              <span>
                <b className="text-ink">{c.key}</b> <span style={{ color: RATING_COLOR[c.rating] }}>{ratingLabel(c.rating)}</span>
              </span>
              <span className="text-xs text-ink-faint">
                {g.xp} XP · {Object.entries(g.traits).map(([k, v]) => `${k} +${v}`).join(', ')}
              </span>
            </li>
          );
        })}
      </ul>
    </Note>
  );
}

function ChoiceNotes({ choice, heading }: { choice: Choice; heading: string }) {
  return (
    <Note title={heading} accent={RATING_COLOR[choice.rating]}>
      <p>
        <b className="text-ink">Rationale:</b> {choice.rationale}
      </p>
      <p className="mt-1">
        <b className="text-ink">Workplace example:</b> {choice.workplaceExample}
      </p>
    </Note>
  );
}

/** The spoken script for a step (presenter view only; never on stage). */
function Script({ title = 'Script', testId, children }: { title?: string; testId: string; children: ReactNode }) {
  return (
    <div className="rounded-xl border border-amber/40 bg-amber/[0.06] p-3" data-testid={testId}>
      <div className="mb-1 text-xs font-bold uppercase tracking-[0.1em] text-amber">{title}</div>
      <div className="space-y-2">{children}</div>
    </div>
  );
}

function Line({ k, children }: { k: string; children: ReactNode }) {
  return (
    <p>
      <b className="text-ink">{k}:</b> {children}
    </p>
  );
}

/** The practice card for between sessions: summary here, the printable page in the guide. */
function PracticeCardNote({ lesson }: { lesson: Lesson }) {
  const c = lesson.practiceCard;
  return (
    <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3" data-testid="practice-card-note">
      <div className="mb-1 flex items-center justify-between gap-2">
        <span className="text-xs font-bold uppercase tracking-[0.1em] text-[#b4bdd0]">Practice card · between sessions</span>
        <a href={`#/guide/${lesson.week}/card`} target="_blank" rel="noopener" className="focus-ring rounded-lg border border-white/15 px-2 py-1 text-xs font-semibold text-ink hover:bg-white/10" data-testid="open-practice-card">
          Print ↗
        </a>
      </div>
      <p className="font-semibold text-ink">
        {c.title} <span className="font-normal text-ink-faint">· {c.format === 'role-play' ? 'role-play' : 'rewrite'}, {c.minutes} min</span>
      </p>
      <p className="mt-1">{c.setup}</p>
      <ul className="mt-1 list-disc space-y-0.5 pl-4">
        {c.checklist.map((x) => (
          <li key={x}>{x}</li>
        ))}
      </ul>
    </div>
  );
}

function Note({ title, children, accent }: { title: string; children: ReactNode; accent?: string }) {
  return (
    <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
      <div className="mb-1 text-xs font-bold uppercase tracking-[0.1em]" style={{ color: accent ?? '#b4bdd0' }}>
        {title}
      </div>
      <div>{children}</div>
    </div>
  );
}
