// A module on stage (Academy Stage 2): intro → term cards → "what is the caller asking?" → recall check →
// wrap → summary. Keys (controls.ts): →/N next, ←/B back, 1–4 choose, hold Enter to lock in (on the wrap:
// to complete), Esc back to the course page (the run stays in progress). Nothing private is drawn here:
// the facilitator's script (say, ask the room, listen for) is in the side panel only.
import type { ReactNode } from 'react';
import { HOLD_MS, HoldButton } from '../components/HoldButton';
import { useStore } from '../store';
import { findCourse, moduleXpFor } from '../../shared/academy';
import { CONTENT } from '../../shared/generated/content';
import { SignatureBadge } from '../components/SignatureBadge';
import { moduleScore, moduleSteps } from '../../shared/modules';
import type { CallerDecision, ChoiceKey, RecallItem, TermCard } from '../../shared/schema';
import { answerOf, questionOf, useModule } from './store';
import { BackButton, Crumbs, TeamChip, useFocusTeam } from '../screens/Academy';

const GOOD = '#7fe3da';
const BAD = '#ff9b8a';

export function ModuleScreen() {
  const content = useModule((s) => s.content);
  const run = useModule((s) => s.run);
  const step = useModule((s) => s.step);
  const error = useModule((s) => s.error);
  const leave = useModule((s) => s.leave);
  const academy = useStore((s) => s.state!.academy);
  const team = useFocusTeam();
  if (!content || !run) {
    return (
      <div className="absolute inset-0 flex items-center justify-center" data-testid="module-missing">
        <div className="glass rounded-[32px] p-10 text-[30px] text-ink-soft">{error ?? 'Choose a module on the course page.'}</div>
        <BackButton label="Course" onClick={leave} testId="module-back" />
      </div>
    );
  }
  const course = findCourse(academy, run.courseId);
  const steps = moduleSteps(content);
  const index = steps.indexOf(step);
  const term = step.startsWith('term:') ? content.terms.find((t) => `term:${t.id}` === step) : undefined;
  const q = questionOf(content, step);

  return (
    <div className="absolute inset-0" data-testid="module" data-module={run.module} data-step={step} data-kind={run.kind} data-status={run.status}>
      <header className="absolute left-16 right-[640px] top-12">
        <Crumbs items={[{ label: course?.title ?? 'Course', onClick: leave, testId: 'crumb-course' }, { label: `Module ${content.position}` }]} />
        <h1 className="mt-2 text-[52px] font-extrabold leading-none tracking-tight text-ink" data-testid="module-title">
          {content.title}
        </h1>
      </header>
      <TeamChip team={team} academy={academy} />
      {run.kind === 'practice' && (
        <div className="absolute right-16 top-32 rounded-full bg-white/10 px-5 py-2 text-[20px] font-semibold text-ink-soft" data-testid="module-practice">
          Practice · not counted
        </div>
      )}
      <StepDots count={steps.length} index={index} />

      <div className="absolute left-16 right-16 top-[200px] bottom-[150px]">
        {step === 'intro' && <Intro />}
        {term && <TermCardView term={term} />}
        {q && <Question q={q} />}
        {step === 'wrap' && <Wrap />}
        {step === 'summary' && <Summary />}
      </div>

      <NavBar />
    </div>
  );
}

function StepDots({ count, index }: { count: number; index: number }) {
  return (
    <div className="absolute left-16 top-[160px] flex gap-1.5" role="img" aria-label={`Step ${index + 1} of ${count}`} data-testid="module-progress">
      {Array.from({ length: count }, (_, i) => (
        <span key={i} className={`h-2 w-10 rounded-full ${i < index ? 'bg-white/45' : i === index ? 'bg-white' : 'bg-white/12'}`} />
      ))}
    </div>
  );
}

function Intro() {
  const content = useModule((s) => s.content)!;
  return (
    <div className="glass flex h-full flex-col justify-center rounded-[36px] px-20" data-testid="module-intro" data-fit>
      <div className="text-[24px] font-semibold uppercase tracking-[0.14em] text-ink-faint">
        Module {content.position} · about {content.minutes.live} minutes
      </div>
      <div className="mt-4 text-[64px] font-extrabold leading-tight text-ink">{content.intro.headline}</div>
      <ul className="mt-8 space-y-4">
        {content.intro.points.map((p) => (
          <li key={p} className="flex gap-4 text-[34px] leading-snug text-ink-soft">
            <span aria-hidden="true" className="text-ink-faint">•</span>
            {p}
          </li>
        ))}
      </ul>
      <div className="mt-10 text-[24px] text-ink-faint">
        {content.terms.length} terms · {content.decisions.length} callers · {content.recall.length} recall questions
      </div>
    </div>
  );
}

export function roleName(roles: { id: string; name: string }[], id: string) {
  return roles.find((r) => r.id === id)?.name ?? id;
}

function Field({ label, children, testId, compact }: { label: string; children: ReactNode; testId?: string; compact?: boolean }) {
  return (
    <div data-testid={testId}>
      <div className="text-[19px] font-semibold uppercase tracking-[0.14em] text-ink-faint">{label}</div>
      <div className={`mt-1.5 ${compact ? 'text-[23px]' : 'text-[26px]'} leading-snug text-ink`}>{children}</div>
    </div>
  );
}

/** A term card. `compact` is the reference library's size: its card area is narrower than a module's. */
export function TermCardView({ term, roles: rolesProp, names: namesProp, compact = false }: { term: TermCard; roles?: { id: string; name: string }[]; names?: Record<string, string>; compact?: boolean }) {
  const storeRoles = useModule((s) => s.roles);
  const storeNames = useModule((s) => s.termNames);
  const roles = rolesProp ?? storeRoles;
  const names = namesProp ?? storeNames;
  return (
    <div className="grid h-full grid-cols-[1.1fr_1fr] grid-rows-[minmax(0,1fr)] gap-8" data-testid="term-card" data-term={term.id}>
      <div className={`glass flex min-h-0 flex-col rounded-[36px] ${compact ? 'p-9' : 'p-12'}`} data-fit>
        <div className="text-[20px] font-semibold uppercase tracking-[0.14em] text-ink-faint">Term</div>
        <div className={`mt-2 ${compact ? 'text-[52px]' : 'text-[72px]'} font-extrabold leading-none text-ink`} data-testid="term-name">
          {term.term}
        </div>
        <p className={`${compact ? 'mt-4 text-[27px]' : 'mt-6 text-[34px]'} leading-snug text-ink`} data-testid="term-definition">
          {term.definition}
        </p>
        <div className={`${compact ? 'mt-5 p-5 text-[23px]' : 'mt-8 p-6 text-[27px]'} rounded-[24px] bg-white/6 leading-snug text-ink-soft`} data-testid="term-analogy">
          <span className="font-semibold text-ink">Think of it like this: </span>
          {term.analogy}
        </div>
        <div className={`mt-auto pt-5 font-mono ${compact ? 'text-[19px]' : 'text-[23px]'} text-[#bfe9ff]`} data-testid="term-example">
          {term.example}
        </div>
      </div>
      <div className={`glass flex min-h-0 flex-col rounded-[36px] ${compact ? 'gap-4 p-8' : 'gap-6 p-10'}`} data-fit>
        <Field label="Callers say" testId="term-callers" compact={compact}>
          {term.callersSay.map((c) => (
            <div key={c} className="italic">
              {c}
            </div>
          ))}
        </Field>
        <Field label="Often mixed up" testId="term-mixup" compact={compact}>
          {term.mixUp}
        </Field>
        <Field label={`Who handles it: ${roleName(roles, term.handledBy)}`} testId="term-handoff" compact={compact}>
          <span data-role={term.handledBy}>{term.handoff}</span>
        </Field>
        {term.related.length > 0 && (
          <div className="mt-auto flex flex-wrap gap-2" data-testid="term-related">
            <span className="mr-1 self-center text-[19px] font-semibold uppercase tracking-[0.14em] text-ink-faint">Related</span>
            {term.related.map((r) => (
              <span key={r} className="rounded-full border border-white/15 px-4 py-1.5 text-[20px] text-ink-soft">
                {names[r] ?? r}
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function Question({ q }: { q: CallerDecision | RecallItem }) {
  const run = useModule((s) => s.run)!;
  const roles = useModule((s) => s.roles);
  const selected = useModule((s) => s.selected[q.id]);
  const select = useModule((s) => s.select);
  const answer = answerOf(run, q.id);
  const caller = 'caller' in q;
  const chosen = answer?.choice ?? selected;
  return (
    <div className="grid h-full grid-cols-[1fr_1.15fr] grid-rows-[minmax(0,1fr)] gap-8" data-testid="module-question" data-item={q.id} data-answered={answer ? 'yes' : 'no'}>
      <div className="glass flex min-h-0 flex-col rounded-[36px] px-10 py-9" data-testid="question-panel" data-fit>
        <div className="text-[20px] font-semibold uppercase tracking-[0.14em] text-ink-faint">{caller ? 'What is the caller asking?' : 'Recall check'}</div>
        {caller ? (
          <>
            <blockquote className="mt-5 rounded-[28px] bg-white/8 px-7 py-6 text-[30px] italic leading-snug text-ink" data-testid="caller-quote">
              {(q as CallerDecision).caller}
            </blockquote>
            <div className="mt-6 text-[32px] font-bold leading-snug text-ink">{(q as CallerDecision).question}</div>
          </>
        ) : (
          <div className="mt-6 text-[42px] font-bold leading-snug text-ink">{(q as RecallItem).prompt}</div>
        )}
        {answer && (
          <div className="mt-auto rounded-[24px] px-6 py-5 text-[24px] leading-snug text-ink" style={{ background: answer.correct ? 'rgba(43,179,168,0.16)' : 'rgba(255,120,100,0.14)' }} data-testid="question-feedback" data-correct={answer.correct}>
            <div className="font-bold" style={{ color: answer.correct ? GOOD : BAD }}>
              {answer.correct ? 'Right.' : `Not quite: the answer is ${answer.answer}.`}
            </div>
            <div className="mt-1">{caller ? (q as CallerDecision).explain : (q as RecallItem).why}</div>
            {caller && <div className="mt-2 text-ink-soft">Who handles it: {roleName(roles, (q as CallerDecision).handledBy)}</div>}
          </div>
        )}
      </div>
      <div className="flex min-h-0 flex-col gap-5" data-fit>
        {q.choices.map((c) => {
          const isChosen = chosen === c.key;
          const isRight = !!answer && c.key === answer.answer;
          const isWrong = !!answer && isChosen && !answer.correct;
          return (
            <button
              key={c.key}
              type="button"
              onClick={() => select(c.key as ChoiceKey)}
              disabled={!!answer || run.status !== 'in_progress'}
              className={`focus-ring glass flex flex-1 items-center gap-6 rounded-[28px] px-8 text-left transition ${isChosen && !answer ? 'ring-4 ring-white/70' : ''} ${!answer ? 'hover:bg-white/10' : ''}`}
              style={isRight ? { boxShadow: `inset 0 0 0 4px ${GOOD}` } : isWrong ? { boxShadow: `inset 0 0 0 4px ${BAD}` } : undefined}
              data-testid={`module-choice-${c.key}`}
              data-chosen={isChosen || undefined}
              data-right={isRight || undefined}
            >
              <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-white/10 text-[32px] font-extrabold text-ink">{c.key}</span>
              <span className="text-[32px] font-semibold leading-snug text-ink">{c.text}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function Wrap() {
  const content = useModule((s) => s.content)!;
  const run = useModule((s) => s.run)!;
  const score = moduleScore(content, run.answers);
  return (
    <div className="glass flex h-full flex-col justify-center rounded-[36px] px-20" data-testid="module-wrap" data-fit>
      <div className="text-[24px] font-semibold uppercase tracking-[0.14em] text-ink-faint">Takeaway</div>
      <div className="mt-4 text-[54px] font-extrabold leading-tight text-ink">{content.wrap.takeaway}</div>
      <div className="mt-10 text-[30px] text-ink-soft" data-testid="wrap-score">
        Callers {score.callerRight} of {score.callerTotal} · Recall {score.recallRight} of {score.recallTotal}
      </div>
    </div>
  );
}

function Summary() {
  const content = useModule((s) => s.content)!;
  const run = useModule((s) => s.run)!;
  const academy = useStore((s) => s.state!.academy);
  const team = useFocusTeam();
  const score = moduleScore(content, run.answers);
  const course = findCourse(academy, run.courseId);
  const done = team.progress?.modules?.[run.courseId]?.done ?? [];
  const total = course?.modules.length ?? 0;
  // Academy Stage 3: the module's XP joins the team's pool; a level-up, a new stage and a completed school's
  // signature item are celebrated (only right after completing: `before` is the progress just before).
  const before = useModule((s) => s.before);
  const progress = team.progress;
  const xp = run.kind === 'original' ? moduleXpFor(CONTENT.progression, score.right) : 0;
  const levelUp = !!before && !!progress && progress.level > before.level;
  const stageUp = !!before && !!progress && progress.stage > before.stage;
  const newSignatures = before && progress ? (progress.signatures ?? []).filter((x) => !(before.signatures ?? []).some((b) => b.schoolId === x.schoolId)) : [];
  return (
    <div className="glass flex h-full flex-col justify-center rounded-[36px] px-20" data-testid="module-summary" data-fit>
      <div className="text-[24px] font-semibold uppercase tracking-[0.14em] text-ink-faint">{run.kind === 'practice' ? 'Practice finished' : 'Module complete'}</div>
      <div className="mt-3 text-[64px] font-extrabold leading-tight text-ink">{content.title}</div>
      <div className="mt-8 flex gap-10 text-[34px] text-ink" data-testid="summary-score">
        <span>
          Callers <b>{score.callerRight}</b> of {score.callerTotal}
        </span>
        <span>
          Recall <b>{score.recallRight}</b> of {score.recallTotal}
        </span>
      </div>
      {run.kind === 'original' ? (
        <>
          <div className="mt-8 text-[28px] text-ink-soft" data-testid="summary-course">
            {course?.title}: {done.length} of {total} modules complete. Every term stays in the reference library.
          </div>
          {progress && (
            <div className={`mt-6 flex flex-wrap items-center gap-5 text-[28px] text-ink ${before ? 'celebrate-level' : ''}`} data-testid="summary-xp">
              <span>
                <b>+{xp} XP</b> for the team
              </span>
              <span className="text-ink-soft">
                Level {progress.level} · {progress.xp} XP · {progress.stageName}
              </span>
              {(levelUp || stageUp) && (
                <span className="rounded-full bg-[#ffd27a] px-5 py-1.5 text-[24px] font-bold text-[#0b1120]" data-testid="module-level-up">
                  {stageUp ? `New stage: ${progress.stageName}` : `Level up! Level ${progress.level}`}
                </span>
              )}
            </div>
          )}
          {newSignatures.map((sig) => (
            <div key={sig.schoolId} className="celebrate-level mt-6 flex items-center gap-5 text-[28px] text-ink" data-testid="summary-signature">
              <SignatureBadge icon={sig.icon} size={56} />
              <span>
                <b>School complete · new signature item: {sig.name}</b>
                <span className="text-ink-soft"> · a patch on the sleeve</span>
              </span>
            </div>
          ))}
        </>
      ) : (
        <div className="mt-8 text-[28px] text-ink-soft">Practice doesn't change the course record.</div>
      )}
    </div>
  );
}

function NavBar() {
  const content = useModule((s) => s.content)!;
  const run = useModule((s) => s.run)!;
  const step = useModule((s) => s.step);
  const selected = useModule((s) => s.selected);
  const hold = useModule((s) => s.hold);
  const { next, back, lockIn, complete, leave } = useModule.getState();
  const steps = moduleSteps(content);
  const index = steps.indexOf(step);
  const q = questionOf(content, step);
  const answered = q ? !!answerOf(run, q.id) : true;
  const canLock = !!q && !answered && !!selected[q.id] && run.status === 'in_progress';
  const canComplete = step === 'wrap' && run.status === 'in_progress';
  const btn = 'focus-ring rounded-full px-7 py-3 text-[22px] font-semibold disabled:cursor-not-allowed disabled:opacity-35';
  return (
    <div className="absolute bottom-12 left-16 right-16 flex items-center justify-between" data-testid="module-nav">
      <div className="flex gap-3">
        <button type="button" className={`${btn} bg-white/8 text-ink-soft hover:bg-white/15`} onClick={leave} data-testid="module-leave">
          ← Course
        </button>
        <button type="button" className={`${btn} bg-white/8 text-ink-soft hover:bg-white/15`} onClick={back} disabled={index <= 0 || step === 'summary'} data-testid="module-prev">
          Back
        </button>
      </div>
      <div className="flex items-center gap-3">
        {hold && (canLock || canComplete) && <HoldBar since={hold.since} />}
        {canLock && (
          <HoldButton label="Hold to lock in" onConfirm={lockIn} testId="module-lock" className={`${btn} bg-white text-[#10141f]`}>
            Hold to lock in {selected[q!.id]}
          </HoldButton>
        )}
        {canComplete && (
          <HoldButton label="Hold to complete the module" onConfirm={() => void complete()} testId="module-complete" className={`${btn} bg-white text-[#10141f]`}>
            Hold to complete
          </HoldButton>
        )}
        {step !== 'summary' && !canComplete && (
          <button type="button" className={`${btn} bg-white/15 text-ink hover:bg-white/25`} onClick={next} disabled={!answered && run.status === 'in_progress'} data-testid="module-next">
            Next →
          </button>
        )}
        {step === 'wrap' && run.status === 'completed' && (
          <button type="button" className={`${btn} bg-white/15 text-ink hover:bg-white/25`} onClick={next} data-testid="module-next">
            Summary →
          </button>
        )}
      </div>
    </div>
  );
}

function HoldBar({ since }: { since: number }) {
  return (
    <div className="h-2 w-40 overflow-hidden rounded-full bg-white/15" aria-hidden="true" data-testid="module-hold">
      <div key={since} className="h-full origin-left bg-white" style={{ animation: `hold-fill ${HOLD_MS}ms linear forwards` }} />
    </div>
  );
}
