// The lesson on the presentation stage (1920 x 1080). Shows only what participants should see:
// story, character, scenario, choices, reactions, consequences, feedback, debrief prompts and
// the proposed growth. Facilitator notes, rationale and workplace examples never appear here.
import { useEffect, useState, type ReactNode } from 'react';
import { AbilityGlyph } from '../components/AbilityGlyph';
import { PinBadge } from '../components/PinBadge';
import { CharacterArt, CoworkerArt, growthOf } from '../components/CharacterArt';
import { HOLD_MS } from '../components/HoldButton';
import type { Cue } from '../components/SoftCharacter';
import { CONTENT, paletteHex, WEEKS } from '../lib/content';
import { useStore } from '../store';
import { activeVariants, fillTokens, smartQuotes, findChoice, findDecision, parseStep, proposeLesson, strongestChoice, teachIndex, type Picks } from '../../shared/lessons';
import type { Choice, ChoiceKey, Decision, Lesson, Rating, Reaction } from '../../shared/schema';
import { itemsPhrase, upgradesBetween } from '../../shared/growth';
import { lookFor, lookForStage, type Outcome } from '../../shared/progression';
import { SignatureBadge } from '../components/SignatureBadge';
import type { TeamCard } from '../../shared/types';
import { elapsedOf, UNDO_MS, useLesson } from './store';

/** How long after a lock-in or reveal the character's one-shot movement may still start. */
const CUE_MS = 2500;

export const RATING_COLOR: Record<Rating, string> = { strongest: '#3fd39a', almost: '#7fb2ff', partly: '#ffd27a', backfires: '#ff9a8a' };
export const ratingLabel = (r: Rating) => CONTENT.progression.ratings[r].label;
const TRAIT_LABEL = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

export function LessonScreen() {
  const state = useStore((s) => s.state)!;
  const setScreen = useStore((s) => s.setScreen);
  const lesson = useLesson((s) => s.lesson);
  const attempt = useLesson((s) => s.attempt);
  const loading = useLesson((s) => s.loading);
  const step = useLesson((s) => s.progress.step);
  const session = state.session;
  const team = session ? state.teams.find((t) => t.id === session.teamId) : undefined;

  useEffect(() => {
    const l = useLesson.getState();
    if (team && l.teamId !== team.id) void l.load(team.id);
  }, [team]);

  if (!team) {
    return <Message title="No session running" body="Start a training session for a team to play a lesson." action={() => setScreen('home')} />;
  }
  if (!lesson || !attempt) {
    return loading ? <Message title="Opening the lesson…" /> : <Message title="No lesson in progress" body="Open the office and choose this week's destination." action={() => setScreen('office')} />;
  }

  const accent = paletteHex(team.paletteKey);
  return (
    <div className="absolute inset-0" data-testid="lesson" data-step={step} data-week={attempt.week}>
      <StepView key={step} lesson={lesson} team={team} accent={accent} step={step} />
      <HoldMeter />
      <UndoToast />
    </div>
  );
}

function Message({ title, body, action }: { title: string; body?: string; action?: () => void }) {
  return (
    <div className="absolute inset-0 flex items-center justify-center" data-testid="lesson-message">
      <div className="glass max-w-[900px] rounded-[36px] p-14 text-center" style={{ background: 'rgba(14,21,38,0.8)' }}>
        <h2 className="text-[48px] font-extrabold text-ink">{title}</h2>
        {body && <p className="mt-4 text-[26px] text-ink-soft">{body}</p>}
        {action && (
          <button type="button" onClick={action} className="focus-ring mt-8 rounded-full bg-white/10 px-8 py-3 text-[24px] font-semibold text-ink hover:bg-white/15">
            Continue
          </button>
        )}
      </div>
    </div>
  );
}

function StepView({ lesson, team, accent, step }: { lesson: Lesson; team: TeamCard; accent: string; step: string }) {
  const { decisionKey, phase } = parseStep(step);
  const t = (s: string) => smartQuotes(fillTokens(s, team));
  if (decisionKey && phase) {
    const decision = findDecision(lesson, decisionKey)!;
    if (phase === 'present') return <PresentView lesson={lesson} decision={decision} team={team} accent={accent} t={t} />;
    if (phase === 'feedback') return <FeedbackView lesson={lesson} decision={decision} team={team} accent={accent} t={t} />;
    return <DebriefView lesson={lesson} decision={decision} team={team} accent={accent} t={t} />;
  }
  const teach = teachIndex(step);
  if (teach >= 0 && lesson.teach[teach]) return <TeachView lesson={lesson} team={team} accent={accent} t={t} index={teach} />;
  switch (step) {
    case 'intro':
      return <IntroView lesson={lesson} team={team} accent={accent} t={t} />;
    case 'hook':
      return <HookView lesson={lesson} team={team} accent={accent} t={t} />;
    case 'model':
      return <ModelView lesson={lesson} team={team} accent={accent} t={t} />;
    case 'takeaway':
      return <TakeawayView lesson={lesson} team={team} accent={accent} t={t} />;
    default:
      return <SummaryView lesson={lesson} team={team} accent={accent} />;
  }
}

interface ViewProps {
  lesson: Lesson;
  team: TeamCard;
  accent: string;
  t: (s: string) => string;
}

// ---------------------------------------------------------------------------
// Shared pieces
// ---------------------------------------------------------------------------
function TopBar({ lesson, accent, decisionIndex, chip }: { lesson: Lesson; accent: string; decisionIndex?: number; chip?: ReactNode }) {
  return (
    <div className="absolute left-16 right-16 top-10 flex items-center justify-between gap-8">
      <div className="min-w-0">
        <div className="flex items-center gap-4 text-[20px] font-semibold uppercase tracking-[0.14em]" style={{ color: accent }}>
          Week {lesson.week} · {lesson.skill}
          <PracticeTag />
        </div>
        <div className="truncate text-[36px] font-extrabold text-ink">{lesson.title}</div>
      </div>
      {decisionIndex !== undefined && (
        <div className="flex shrink-0 items-center gap-4 text-[22px] text-ink-soft" data-testid="decision-progress">
          Decision {decisionIndex + 1} of {lesson.decisions.length}
          <span className="flex gap-2">
            {lesson.decisions.map((d, i) => (
              <span key={d.key} className="h-3.5 w-10 rounded-full" style={{ background: i <= decisionIndex ? accent : 'rgba(255,255,255,0.14)', opacity: i < decisionIndex ? 0.55 : 1 }} />
            ))}
          </span>
        </div>
      )}
      <div className="flex shrink-0 items-center gap-3">
        <Timer />
        {chip}
      </div>
    </div>
  );
}

/** Replays are practice: marked on every screen so nobody expects them to count. */
function PracticeTag() {
  const replay = useLesson((s) => s.attempt?.kind === 'replay');
  if (!replay) return null;
  return (
    <span className="rounded-full border border-white/25 px-3 py-0.5 text-[16px] tracking-[0.1em] text-ink-soft" data-testid="practice-tag">
      Practice
    </span>
  );
}

function Chip({ children, color = '#ffd27a', testId }: { children: ReactNode; color?: string; testId?: string }) {
  return (
    <div className="flex items-center gap-3 rounded-full border px-6 py-2.5 text-[22px] font-semibold" style={{ borderColor: `${color}80`, background: `${color}1a`, color }} data-testid={testId}>
      <span className="h-3 w-3 rounded-full" style={{ background: color }} /> {children}
    </div>
  );
}

function Timer() {
  const timer = useLesson((s) => s.timer);
  const [, tick] = useState(0);
  useEffect(() => {
    if (!timer.running) return;
    const id = setInterval(() => tick((n) => n + 1), 500);
    return () => clearInterval(id);
  }, [timer.running]);
  if (!timer.running && !timer.elapsed) return null;
  const s = Math.floor(elapsedOf(timer) / 1000);
  return (
    <div className={`rounded-full border border-white/15 bg-white/5 px-5 py-2.5 text-[22px] font-semibold tabular-nums ${timer.running ? 'text-ink' : 'text-ink-faint'}`} data-testid="timer" aria-label="Discussion timer">
      ⏱ {Math.floor(s / 60)}:{String(s % 60).padStart(2, '0')}
    </div>
  );
}

/**
 * How the character looks right now: the approved decisions plus the ones locked in during this
 * lesson (an original lesson not yet approved). A miss pulls the look down (one stage lower and
 * rough); it stays visibly behind until streaks win the missed steps back (shared/progression.ts).
 */
export function useLiveLook(team: TeamCard): { stage: number; mess: number } {
  const attempt = useLesson((s) => s.attempt);
  const decisions = useLesson((s) => s.decisions);
  const lesson = useLesson((s) => s.lesson);
  // The Soft Skills school's falling-behind setting (Admin → Organization & Academy).
  const behindLook = useStore((s) => {
    const academy = s.state?.academy;
    const school = academy?.schools.find((x) => x.courses.some((c) => c.id === 'soft-skills'));
    return school?.behindLook ?? true;
  });
  const p = team.progress;
  if (!p) return { stage: 1, mess: 0 };
  if (!attempt || !lesson || attempt.kind !== 'original' || attempt.approvedAt || attempt.status === 'abandoned') return { stage: p.stage, mess: p.mess };
  const order = new Map(lesson.decisions.map((d, i) => [d.key, i]));
  const locked = [...decisions].sort((a, b) => (order.get(a.decisionKey) ?? 0) - (order.get(b.decisionKey) ?? 0)).map((d): Outcome => (d.rating === 'strongest' ? 'hit' : 'miss'));
  // The stage earned comes from the server (overall progress on the team's courses, Academy Stage 3);
  // older state without it falls back to the lessons alone.
  const look =
    p.earnedStage !== undefined
      ? lookForStage(CONTENT.progression, [...p.outcomes, ...locked], p.earnedStage, behindLook)
      : lookFor(CONTENT.progression, [...p.outcomes, ...locked], p.lessonsApproved, behindLook);
  return { stage: look.stage, mess: look.mess };
}

function Hero({ team, accent, expression, cast = [], big = false, compact = false, cue }: { team: TeamCard; accent: string; expression: Reaction; cast?: Decision['cast']; big?: boolean; compact?: boolean; cue?: Cue | null }) {
  const { stage, mess } = useLiveLook(team);
  const coworker = cast[0];
  const cw = coworker ? CONTENT.cast.coworkers.find((c) => c.id === coworker.coworker) : undefined;
  return (
    <div className="absolute bottom-0 left-6 h-[900px] w-[500px]" data-testid="lesson-hero" data-expression={expression}>
      <div className="absolute bottom-[70px] left-[45%] h-[520px] w-[520px] -translate-x-1/2 rounded-full" style={{ background: `radial-gradient(closest-side, ${accent}40, transparent)` }} />
      {cw && coworker && (
        <div className="absolute bottom-[52px] left-[250px] w-[290px] text-center" data-testid="lesson-coworker">
          <CoworkerArt coworkerId={cw.id} accent={cw.accent} pose={coworker.pose} title={`${cw.name}, ${cw.role}`} className={`mx-auto ${compact ? 'h-[480px] w-[257px]' : 'h-[540px] w-[290px]'} opacity-90`} />
          <div className="mt-1 text-[18px] font-semibold text-ink-faint">
            {cw.name} · {cw.role}
          </div>
        </div>
      )}
      <div className={`absolute bottom-[40px] ${cw ? 'left-[2px]' : 'left-[40px]'}`} data-testid="lesson-team-figure">
        <CharacterArt
          characterId={team.characterId}
          accent={accent}
          stage={stage}
          mess={mess}
          expression={expression}
          cue={cue}
          {...growthOf(team.progress)}
          title={`${team.characterName}, ${expression}`}
          className={compact ? 'h-[640px] w-[343px]' : big ? 'h-[820px] w-[440px]' : 'h-[760px] w-[408px]'}
        />
      </div>
    </div>
  );
}

function Panel({ children, className = '', testId }: { children: ReactNode; className?: string; testId?: string }) {
  return (
    <section className={`glass rounded-[32px] ${className}`} style={{ background: 'rgba(14,21,38,0.8)' }} data-testid={testId}>
      {children}
    </section>
  );
}

function Label({ children, color }: { children: ReactNode; color?: string }) {
  return (
    <div className="text-[18px] font-semibold uppercase tracking-[0.14em]" style={{ color: color ?? '#909bb3' }}>
      {children}
    </div>
  );
}

function RatingPill({ rating }: { rating: Rating }) {
  const c = RATING_COLOR[rating];
  return (
    <span className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-full px-4 py-1.5 text-[19px] font-bold" style={{ background: `${c}22`, color: c, border: `1.5px solid ${c}66` }} data-testid="rating-pill" data-rating={rating}>
      {ratingLabel(rating)}
    </span>
  );
}

function Letter({ k, color, solid }: { k: string; color: string; solid?: boolean }) {
  return (
    <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl text-[28px] font-extrabold" style={{ background: solid ? color : 'rgba(255,255,255,0.1)', color: solid ? '#0b1120' : '#f4f6fb' }}>
      {k}
    </span>
  );
}

function usePicks(): Picks {
  const decisions = useLesson((s) => s.decisions);
  return Object.fromEntries(decisions.map((d) => [d.decisionKey, d.choiceKey as ChoiceKey]));
}

// ---------------------------------------------------------------------------
// Steps
// ---------------------------------------------------------------------------
function IntroView({ lesson, team, accent, t }: ViewProps) {
  const week = WEEKS.find((w) => w.week === lesson.week);
  return (
    <div className="screen-in absolute inset-0" data-testid="lesson-intro">
      <Hero team={team} accent={accent} expression="neutral" big />
      <div className="absolute left-[600px] right-24 top-[120px]">
        <div className="flex items-center gap-4 text-[26px] font-semibold uppercase tracking-[0.16em]" style={{ color: accent }}>
          Week {lesson.week} · {lesson.skill}
          <PracticeTag />
        </div>
        <h1 className="mt-3 text-[104px] font-extrabold leading-[0.98] tracking-tight text-ink">{lesson.title}</h1>
        <p className="mt-6 text-[30px] text-ink-soft">
          {team.characterName} and {team.teamName} · about {lesson.minutes} minutes · {lesson.decisions.length} decisions
        </p>
        <Panel className="mt-12 p-10">
          <Label>Today we practise</Label>
          <ol className="mt-5 space-y-4">
            {lesson.objectives.map((o, i) => (
              <li key={o} className="flex gap-5 text-[32px] leading-snug text-ink">
                <span className="mt-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[22px] font-bold" style={{ background: `${accent}30`, color: accent }}>
                  {i + 1}
                </span>
                {t(o)}
              </li>
            ))}
          </ol>
        </Panel>
        {week && (
          <div className="mt-8 flex items-center gap-5 text-[24px] text-ink-soft">
            <span className="flex h-16 w-16 items-center justify-center rounded-2xl border-2 border-dashed border-white/25">
              <AbilityGlyph week={lesson.week} color="rgba(255,255,255,0.55)" size={38} />
            </span>
            Ability to earn: <b className="text-ink">{lesson.ability}</b> · {week.abilityMeaning}
          </div>
        )}
      </div>
    </div>
  );
}

function HookView({ lesson, team, accent, t }: ViewProps) {
  return (
    <div className="screen-in absolute inset-0" data-testid="lesson-hook">
      <TopBar lesson={lesson} accent={accent} chip={<Chip color="#9fb3d9">Hook</Chip>} />
      <Hero team={team} accent={accent} expression="thinking" cast={lesson.hook.cast} big />
      <div className="absolute left-[600px] right-16 top-[170px] flex flex-col gap-7">
        <Panel className="px-12 py-10">
          <p className="text-[38px] font-semibold leading-[1.32] text-ink" data-testid="hook-text">
            {t(lesson.hook.text)}
          </p>
        </Panel>
        <section className="rounded-[32px] border-2 px-12 py-9" style={{ borderColor: `${accent}99`, background: `${accent}1f` }} data-testid="hook-question">
          <Label color={accent}>Question for the room</Label>
          <p className="mt-3 text-[46px] font-extrabold leading-[1.2] text-ink">{t(lesson.hook.question)}</p>
        </section>
      </div>
    </div>
  );
}

/** A concept slide: one idea, a headline and up to three short points, big enough for a shared screen. */
function TeachView({ lesson, team, accent, t, index }: ViewProps & { index: number }) {
  const slide = lesson.teach[index];
  return (
    <div className="screen-in absolute inset-0" data-testid="lesson-teach" data-index={index + 1}>
      <TopBar lesson={lesson} accent={accent} chip={<Chip color="#9fb3d9" testId="teach-chip">{`Teach · ${index + 1} of ${lesson.teach.length}`}</Chip>} />
      <Hero team={team} accent={accent} expression="neutral" big />
      <div className="absolute left-[600px] right-20 top-[230px]">
        <h2 className="text-[80px] font-extrabold leading-[1.04] tracking-tight text-ink" data-testid="teach-headline">
          {t(slide.headline)}
        </h2>
        <ul className="mt-14 space-y-9">
          {slide.points.map((p) => (
            <li key={p} className="flex items-start gap-7 text-[46px] font-semibold leading-[1.2] text-ink-soft" data-testid="teach-point">
              <span className="mt-[18px] h-5 w-5 shrink-0 rounded-full" style={{ background: accent }} />
              {t(p)}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/** What good sounds like: a short call or email, with notes beside the lines that show the skill. */
function ModelView({ lesson, team, accent, t }: ViewProps) {
  const m = lesson.model;
  const email = m.format === 'email';
  const subject = email && m.lines[0]?.speaker === 'Subject' ? m.lines[0] : null;
  const lines = subject ? m.lines.slice(1) : m.lines;
  const Note = ({ note }: { note?: string }) =>
    note ? (
      <div className="flex items-start gap-3 pt-1 text-[24px] font-bold leading-snug" style={{ color: accent }} data-testid="model-note">
        <span aria-hidden className="text-[26px]">←</span>
        {t(note)}
      </div>
    ) : (
      <div />
    );
  return (
    <div className="screen-in absolute inset-0" data-testid="lesson-model" data-format={m.format}>
      <TopBar lesson={lesson} accent={accent} chip={<Chip color="#9fb3d9">What good sounds like</Chip>} />
      <Hero team={team} accent={accent} expression="pleased" compact />
      <div className="absolute bottom-[44px] left-[560px] right-16 top-[150px] flex flex-col">
        <div className="flex items-baseline gap-4">
          <Label color={accent}>{email ? 'An email' : 'A call'}</Label>
          <h2 className="text-[40px] font-extrabold text-ink" data-testid="model-title">
            {t(m.title)}
          </h2>
        </div>
        <Panel className="mt-5 px-9 py-7">
          {subject && (
            <div className="mb-4 grid grid-cols-[1fr_330px] gap-8 border-b border-white/12 pb-4" data-testid="model-line">
              <div className="text-[27px] leading-snug text-ink">
                <span className="font-semibold text-ink-faint">Subject: </span>
                <b>{t(subject.text)}</b>
              </div>
              <Note note={subject.note} />
            </div>
          )}
          <div className="space-y-4">
            {lines.map((l, i) => (
              <div key={i} className="grid grid-cols-[1fr_330px] gap-8" data-testid="model-line">
                <div className={`text-[27px] leading-[1.35] ${email ? 'text-ink' : ''}`}>
                  {!email && l.speaker && (
                    <span className="mr-2 font-bold" style={{ color: l.speaker === '[Name]' ? accent : '#b4bdd0' }}>
                      {t(l.speaker)}:
                    </span>
                  )}
                  <span className="text-ink">{t(email ? l.text : `"${l.text}"`)}</span>
                </div>
                <Note note={l.note} />
              </div>
            ))}
          </div>
        </Panel>
      </div>
    </div>
  );
}

function PresentView({ lesson, decision, team, accent, t }: ViewProps & { decision: Decision }) {
  const progress = useLesson((s) => s.progress);
  const decisions = useLesson((s) => s.decisions);
  const select = useLesson((s) => s.select);
  const picks = usePicks();
  const locked = decisions.find((d) => d.decisionKey === decision.key);
  const selected = locked?.choiceKey ?? progress.selected[decision.key];
  const index = lesson.decisions.indexOf(decision);
  const variants = activeVariants(decision, picks);
  return (
    <div className="screen-in absolute inset-0" data-testid="lesson-present" data-selected={selected ?? ''} data-locked={locked ? 'yes' : 'no'}>
      <TopBar lesson={lesson} accent={accent} decisionIndex={index} chip={locked ? <Chip color={accent} testId="phase-chip">Locked in</Chip> : <Chip testId="phase-chip">Discuss as a team</Chip>} />
      <Hero team={team} accent={accent} expression={locked ? 'neutral' : 'thinking'} cast={decision.cast} />
      <div className="absolute bottom-[44px] left-[560px] right-16 top-[140px] flex flex-col gap-6">
      <Panel className="shrink-0 px-9 py-7" testId="scenario">
        <div className="flex items-center gap-3">
          <span className="rounded-full bg-white/10 px-4 py-1.5 text-[19px] font-semibold text-ink-soft">{t(decision.title)}</span>
        </div>
        <p className="mt-3 text-[32px] font-semibold leading-snug text-ink">
          {t(decision.scenario)}
          {variants.map((v) => (
            <span key={v.text} className="ml-2 rounded-lg px-1.5" style={{ background: '#ffd27a22', color: '#ffe2a8' }} data-testid="variant">
              {t(v.text)}
            </span>
          ))}
        </p>
        <p className="mt-3 text-[25px] text-ink-soft">
          <b className="text-[#ffd27a]">Discuss:</b> {t(decision.discussion)}
        </p>
      </Panel>
      <div className="grid min-h-0 flex-1 grid-cols-2 grid-rows-2 gap-5">
        {decision.choices.map((c) => {
          const isSel = selected === c.key;
          const dim = !!locked && !isSel;
          return (
            <button
              key={c.key}
              type="button"
              disabled={!!locked}
              onClick={() => select(c.key)}
              className="focus-ring flex gap-5 rounded-[28px] border-2 p-6 text-left transition-[background,border-color,opacity] disabled:cursor-default"
              style={{ borderColor: isSel ? accent : 'rgba(255,255,255,0.12)', background: isSel ? `${accent}1f` : 'rgba(255,255,255,0.045)', opacity: dim ? 0.45 : 1 }}
              data-testid={`choice-${c.key}`}
              aria-pressed={isSel}
            >
              <Letter k={c.key} color={accent} solid={isSel} />
              <span className={`${c.text.split(/\s+/).length > 34 ? 'text-[23px]' : 'text-[26px]'} leading-snug text-ink`}>{t(c.text)}</span>
            </button>
          );
        })}
      </div>
      </div>
    </div>
  );
}

function FeedbackView({ lesson, decision, team, accent, t }: ViewProps & { decision: Decision }) {
  const progress = useLesson((s) => s.progress);
  const decisions = useLesson((s) => s.decisions);
  const explore = useLesson((s) => s.explore);
  const lastLock = useLesson((s) => s.lastLock);
  const lastReveal = useLesson((s) => s.lastReveal);
  const locked = decisions.find((d) => d.decisionKey === decision.key);
  const index = lesson.decisions.indexOf(decision);
  if (!locked) return <Message title="Not locked in yet" body="Go back and lock in the team's answer." />;
  const chosen = findChoice(decision, locked.choiceKey)!;
  const revealed = progress.revealed.includes(decision.key);
  const exploring = progress.exploring ? findChoice(decision, progress.exploring) : undefined;
  const best = strongestChoice(decision);
  const shown = exploring ?? chosen;
  // The character nods right after the lock-in and reacts once at the reveal (not after a refresh).
  const fresh = (at: number | undefined) => at !== undefined && Date.now() - at < CUE_MS;
  const cue: Cue | null =
    lastReveal?.decisionKey === decision.key && fresh(lastReveal.at)
      ? { kind: chosen.rating === 'strongest' ? 'cheer' : 'ponder', id: `reveal-${lastReveal.at}` }
      : lastLock?.decisionKey === decision.key && fresh(lastLock.at)
        ? { kind: 'nod', id: `lock-${lastLock.at}` }
        : null;

  return (
    <div className="screen-in absolute inset-0" data-testid="lesson-feedback" data-revealed={revealed ? 'yes' : 'no'} data-exploring={exploring?.key ?? ''}>
      <TopBar
        lesson={lesson}
        accent={accent}
        decisionIndex={index}
        chip={exploring ? <Chip color="#9fb3d9" testId="phase-chip">Exploring · not recorded</Chip> : revealed ? <Chip color={RATING_COLOR.strongest} testId="phase-chip">Strongest move revealed</Chip> : <Chip color={accent} testId="phase-chip">What happened</Chip>}
      />
      <Hero team={team} accent={accent} expression={shown.reaction} cast={decision.cast} compact cue={cue} />
      <SpeechBubble text={t(shown.reactionLine)} accent={accent} />

      <div className="absolute bottom-[44px] left-[560px] right-16 top-[140px] flex flex-col gap-5">
        {revealed && (
          <div className="flex items-center gap-3" data-testid="explore-tabs">
            <span className="mr-2 text-[19px] font-semibold uppercase tracking-[0.12em] text-ink-faint">Explore</span>
            {decision.choices.map((c) => {
              const active = c.key === shown.key;
              return (
                <button
                  key={c.key}
                  type="button"
                  onClick={() => explore(c.key === chosen.key ? null : c.key)}
                  className="focus-ring flex items-center gap-2 rounded-full border px-4 py-1.5 text-[19px] font-semibold"
                  style={{ borderColor: active ? RATING_COLOR[c.rating] : 'rgba(255,255,255,0.15)', background: active ? `${RATING_COLOR[c.rating]}22` : 'transparent', color: active ? '#f4f6fb' : '#b4bdd0' }}
                  data-testid={`explore-${c.key}`}
                >
                  {c.key}
                  {c.key === chosen.key && <span className="text-[15px] text-ink-faint">· your choice</span>}
                </button>
              );
            })}
          </div>
        )}
        <ChoiceOutcome choice={shown} accent={accent} t={t} label={exploring ? `Choice ${shown.key}` : 'Your choice'} revealed={revealed} isExplore={!!exploring} />
        {revealed && !exploring && (chosen.rating === 'strongest' ? <StrongestChosen choice={chosen} t={t} /> : <StrongestReveal best={best} chosen={chosen} t={t} />)}
        {!revealed && (
          <div className="pt-2 text-center text-[22px] text-ink-faint" data-testid="await-reveal">
            Talk it through: what worked, and what might have worked better?
          </div>
        )}
      </div>
    </div>
  );
}

function SpeechBubble({ text, accent }: { text: string; accent: string }) {
  return (
    <div className="absolute left-[40px] top-[236px] w-[470px]" data-testid="reaction-line">
      <div className="relative rounded-[28px] border-2 bg-[#f4f6fb] px-7 py-5 text-[27px] font-semibold leading-snug text-[#0e1526] shadow-xl" style={{ borderColor: accent }}>
        “{text}”
        <span className="absolute -bottom-[14px] left-[150px] h-7 w-7 rotate-45 border-b-2 border-r-2 bg-[#f4f6fb]" style={{ borderColor: accent }} />
      </div>
    </div>
  );
}

function ChoiceOutcome({ choice, accent, t, label, revealed, isExplore }: { choice: Choice; accent: string; t: (s: string) => string; label: string; revealed: boolean; isExplore: boolean }) {
  return (
    <>
      <Panel className="px-8 py-6" testId="your-choice">
        <div className="flex items-center justify-between gap-4">
          <Label>{label}</Label>
          <RatingPill rating={choice.rating} />
        </div>
        <div className="mt-3 flex gap-5">
          <Letter k={choice.key} color={accent} solid />
          <p className="text-[23px] leading-snug text-ink">{t(choice.text)}</p>
        </div>
        <div className="mt-4 border-t border-white/10 pt-4">
          <Label>What happened</Label>
          <p className="mt-1 text-[24px] leading-snug text-ink" data-testid="consequence">
            {t(choice.consequence)}
          </p>
        </div>
      </Panel>
      <div className={`grid gap-5 ${choice.overlooks || isExplore ? 'grid-cols-2' : 'grid-cols-1'}`}>
        <FeedbackCard title="Gets right" color="#3fd39a" text={t(choice.getsRight)} testId="gets-right" />
        {choice.overlooks ? (
          <FeedbackCard title="Overlooks" color="#ffb37a" text={t(choice.overlooks)} testId="overlooks" />
        ) : (
          isExplore && <FeedbackCard title="Taking it further at work" color="#7fb2ff" text={t(choice.improve)} testId="further" />
        )}
      </div>
      {isExplore && choice.rating !== 'strongest' && (
        <div className="grid grid-cols-2 gap-5">
          <FeedbackCard title="Why another response may work better" color="#7fb2ff" text={t(choice.whyAnother ?? '')} />
          <FeedbackCard title="Improve at work" color="#c9a2ff" text={t(choice.improve)} />
        </div>
      )}
    </>
  );
}

function FeedbackCard({ title, color, text, testId }: { title: string; color: string; text: string; testId?: string }) {
  return (
    <div className="rounded-[24px] border bg-white/[0.04] px-7 py-5" style={{ borderColor: `${color}55` }} data-testid={testId}>
      <div className="text-[18px] font-bold uppercase tracking-[0.12em]" style={{ color }}>
        {title}
      </div>
      <p className="mt-1.5 text-[22px] leading-snug text-ink">{text}</p>
    </div>
  );
}

function StrongestReveal({ best, chosen, t }: { best: Choice; chosen: Choice; t: (s: string) => string }) {
  return (
    <div className="screen-in flex flex-col gap-5" data-testid="strongest-reveal">
      <div className="rounded-[28px] border-2 px-8 py-5" style={{ borderColor: `${RATING_COLOR.strongest}aa`, background: `${RATING_COLOR.strongest}12` }}>
        <div className="flex items-center justify-between gap-4">
          <Label color={RATING_COLOR.strongest}>Strongest move · Choice {best.key}</Label>
        </div>
        <p className="mt-2 text-[22px] leading-snug text-ink">{t(best.text)}</p>
        <p className="mt-2 text-[20px] leading-snug text-ink-soft">{t(best.consequence)}</p>
      </div>
      <div className="grid grid-cols-2 gap-5">
        <FeedbackCard title="Why another response may work better" color="#7fb2ff" text={t(chosen.whyAnother ?? '')} testId="why-another" />
        <FeedbackCard title="Improve at work" color="#c9a2ff" text={t(chosen.improve)} testId="improve" />
      </div>
    </div>
  );
}

function StrongestChosen({ choice, t }: { choice: Choice; t: (s: string) => string }) {
  return (
    <div className="screen-in rounded-[28px] border-2 px-8 py-6" style={{ borderColor: `${RATING_COLOR.strongest}aa`, background: `${RATING_COLOR.strongest}12` }} data-testid="strongest-reveal">
      <Label color={RATING_COLOR.strongest}>You found the strongest move</Label>
      <p className="mt-2 text-[24px] leading-snug text-ink">
        <b>Taking it further at work:</b> {t(choice.improve)}
      </p>
    </div>
  );
}

function DebriefView({ lesson, decision, team, accent, t }: ViewProps & { decision: Decision }) {
  const decisions = useLesson((s) => s.decisions);
  const locked = decisions.find((d) => d.decisionKey === decision.key);
  const chosen = locked ? findChoice(decision, locked.choiceKey) : undefined;
  const best = strongestChoice(decision);
  return (
    <div className="screen-in absolute inset-0" data-testid="lesson-debrief">
      <TopBar lesson={lesson} accent={accent} decisionIndex={lesson.decisions.indexOf(decision)} chip={<Chip color="#c9a2ff">Debrief</Chip>} />
      <Hero team={team} accent={accent} expression={chosen?.rating === 'strongest' ? 'pleased' : 'neutral'} />
      <Panel className="absolute left-[600px] right-16 top-[230px] p-14">
        <Label color="#c9a2ff">Debrief · {t(decision.title)}</Label>
        <p className="mt-5 text-[52px] font-bold leading-[1.2] text-ink" data-testid="debrief-prompt">
          {t(decision.debrief)}
        </p>
        <div className="mt-10 flex flex-wrap gap-4 text-[22px]">
          {chosen && (
            <span className="flex items-center gap-3 rounded-full border border-white/15 px-5 py-2 text-ink-soft">
              You chose <b className="text-ink">{chosen.key}</b> <RatingPill rating={chosen.rating} />
            </span>
          )}
          {chosen?.key !== best.key && (
            <span className="flex items-center gap-3 rounded-full border border-white/15 px-5 py-2 text-ink-soft">
              Strongest move <b className="text-ink">{best.key}</b>
            </span>
          )}
        </div>
      </Panel>
    </div>
  );
}

function TakeawayView({ lesson, team, accent, t }: ViewProps) {
  const attempt = useLesson((s) => s.attempt);
  const done = attempt?.status === 'completed';
  return (
    <div className="screen-in absolute inset-0" data-testid="lesson-takeaway">
      <TopBar lesson={lesson} accent={accent} chip={<Chip color={accent}>Wrap</Chip>} />
      <Hero team={team} accent={accent} expression="pleased" big />
      <div className="absolute left-[600px] right-16 top-[150px]">
        <Panel className="px-11 py-9">
          <p className="text-[42px] font-extrabold leading-[1.18] text-ink" data-testid="takeaway-headline">
            {t(lesson.takeaway.headline)}
          </p>
          <ul className="mt-6 space-y-3">
            {lesson.takeaway.points.map((p) => (
              <li key={p} className="flex gap-4 text-[29px] leading-snug text-ink-soft">
                <span className="mt-3 h-3 w-3 shrink-0 rounded-full" style={{ background: accent }} />
                {t(p)}
              </li>
            ))}
          </ul>
        </Panel>
        <section className="mt-6 rounded-[32px] border-2 px-11 py-7" style={{ borderColor: `${accent}99`, background: `${accent}1f` }} data-testid="commitment">
          <Label color={accent}>Your commitment</Label>
          <p className="mt-2 text-[36px] font-bold leading-[1.22] text-ink">{t(lesson.wrap.commitment)}</p>
        </section>
        <div className="mt-6 flex items-center gap-6 rounded-[28px] border p-5" style={{ borderColor: done ? accent : 'rgba(255,255,255,0.14)', background: done ? `${accent}22` : 'rgba(255,255,255,0.03)' }} data-testid="ability-award">
          <span className="flex h-[84px] w-[84px] items-center justify-center rounded-2xl" style={{ background: done ? accent : 'rgba(255,255,255,0.06)', border: done ? undefined : '2px dashed rgba(255,255,255,0.25)' }}>
            <AbilityGlyph week={lesson.week} color={done ? '#0b1120' : 'rgba(255,255,255,0.5)'} size={50} />
          </span>
          <div>
            <Label>{done ? 'Ability earned' : 'Ability earned on completion'}</Label>
            <div className="text-[34px] font-bold text-ink">{lesson.ability}</div>
          </div>
        </div>
      </div>
    </div>
  );
}

function SummaryView({ lesson, team, accent }: { lesson: Lesson; team: TeamCard; accent: string }) {
  const picks = usePicks();
  const attempt = useLesson((s) => s.attempt);
  const awards = useLesson((s) => s.awards);
  const storedRecoveryXp = useLesson((s) => s.recoveryXp);
  const before = useLesson((s) => s.before);
  const replay = attempt?.kind === 'replay';
  const approved = !!attempt?.approvedAt;
  const p = proposeLesson(CONTENT.progression, lesson, picks);
  // On stage the facilitator's bonus and adjustment show as amounts only, never the reason.
  const bonus = awards.find((a) => a.kind === 'bonus');
  const adjustment = awards.find((a) => a.kind === 'adjustment');
  // Missed steps won back by a streak after an earlier miss (a "recovery" entry at completion).
  const progress = team.progress;
  const recoveryXp = replay ? 0 : storedRecoveryXp;
  const recovered = Math.round(recoveryXp / (CONTENT.progression.recovery.xpPerStep || 1));
  const earned = (replay ? 0 : p.xp + recoveryXp) + (bonus?.xp ?? 0) + (adjustment?.xp ?? 0);
  let traits: Partial<Record<string, number>> = replay ? {} : { ...p.traits };
  for (const a of awards) for (const [k, v] of Object.entries(a.traits)) traits[k] = (traits[k] ?? 0) + (v ?? 0);
  const traitList = (Object.entries(traits).filter(([, v]) => v) as [string, number][]).sort((a, b) => b[1] - a[1]);
  const levelUp = approved && before && progress && progress.level > before.level;
  const stageUp = approved && before && progress && progress.stage > before.stage;
  // Visible growth: the lesson's pin (and its objects) while the ability is in the record, then the level
  // upgrades. Right after completing they are celebrated in turn: the item first, then the level-up.
  const pinned = approved && !replay && !!progress?.abilities.includes(p.ability);
  const fresh = !!before;
  const newItem = pinned && (!before || !before.abilities.includes(p.ability));
  const upgrades = levelUp && before && progress ? upgradesBetween(before.level, progress.level) : [];
  // Academy Stage 3: completing the last lesson of a school adds its signature item.
  const newSignatures = approved && before && progress ? (progress.signatures ?? []).filter((s) => !(before.signatures ?? []).some((b) => b.schoolId === s.schoolId)) : [];
  const chip = (
    <Chip color={accent} testId="approval-chip">
      {replay ? 'Practice recorded' : 'Added to progress'}
    </Chip>
  );
  const sign = (n: number) => (n < 0 ? `−${Math.abs(n)}` : `+${n}`);

  return (
    <div className="screen-in absolute inset-0" data-testid="lesson-summary" data-approved={approved} data-replay={replay}>
      <TopBar lesson={lesson} accent={accent} chip={chip} />
      <Hero team={team} accent={accent} expression="pleased" big />
      <div className="absolute left-[600px] right-16 top-[140px]">
        <h2 className="text-[60px] font-extrabold leading-none text-ink">{replay ? 'Practice complete' : 'Lesson complete'}</h2>
        <p className="mt-3 text-[25px] text-ink-soft">
          {replay
            ? 'A replay is practice: these choices show what they would have earned, and nothing is added again.'
            : `Growth added for ${team.teamName}`}
        </p>
        <Panel className="mt-5 px-8 py-4">
          <table className="w-full text-[23px]">
            <tbody>
              {p.decisions.map((d) => (
                <tr key={d.key} className="border-b border-white/10">
                  <td className="py-2 text-ink-soft">Decision {d.key.slice(1)}</td>
                  <td className="py-2 text-ink">{smartQuotes(fillTokens(d.title, team))}</td>
                  <td className="py-2">
                    <RatingPill rating={d.rating} />
                  </td>
                  <td className={`py-2.5 text-right font-bold tabular-nums ${replay ? 'text-ink-faint line-through decoration-2' : 'text-ink'}`}>+{d.xp} XP</td>
                </tr>
              ))}
              {!replay && (
                <tr className="border-b border-white/10">
                  <td className="py-2 text-ink-soft" colSpan={3}>
                    Lesson completed
                  </td>
                  <td className="py-2 text-right font-bold tabular-nums text-ink">+{p.completionXp} XP</td>
                </tr>
              )}
              {recovered > 0 && (
                <tr className="border-b border-white/10" data-testid="recovery-row">
                  <td className="py-2 text-ink-soft" colSpan={3}>
                    Back on pace: a streak won back {recovered} missed {recovered === 1 ? 'step' : 'steps'}
                  </td>
                  <td className="py-2 text-right font-bold tabular-nums text-ink">+{recoveryXp} XP</td>
                </tr>
              )}
              {bonus && (
                <tr className="border-b border-white/10" data-testid="bonus-row">
                  <td className="py-2 text-ink-soft" colSpan={3}>
                    {replay ? 'Replay bonus' : 'Discussion bonus'}
                  </td>
                  <td className="py-2 text-right font-bold tabular-nums text-ink">+{bonus.xp} XP</td>
                </tr>
              )}
              {adjustment && (
                <tr className="border-b border-white/10" data-testid="adjustment-row">
                  <td className="py-2 text-ink-soft" colSpan={3}>
                    Facilitator adjustment
                  </td>
                  <td className="py-2 text-right font-bold tabular-nums text-ink">{sign(adjustment.xp)} XP</td>
                </tr>
              )}
            </tbody>
          </table>
          <div className="mt-3 flex items-center justify-between pt-1">
            <span className="text-[26px] font-bold text-ink">{replay ? 'Added' : 'Total'}</span>
            <span className="text-[42px] font-extrabold tabular-nums" style={{ color: accent }} data-testid="proposed-xp">
              {sign(earned)} XP
            </span>
          </div>
        </Panel>
        <div className="mt-4 grid grid-cols-[1fr_auto] gap-4">
          <Panel className="px-6 py-4">
            <Label>Traits</Label>
            <div className="mt-3 flex flex-wrap gap-2.5">
              {traitList.length ? (
                traitList.map(([k, v]) => (
                  <span key={k} className="rounded-full border border-white/15 bg-white/5 px-4 py-1.5 text-[21px] text-ink">
                    {TRAIT_LABEL(k)} <b style={{ color: v < 0 ? '#ff9a8a' : accent }}>{sign(v)}</b>
                  </span>
                ))
              ) : (
                <span className="text-[21px] text-ink-faint">No trait points for practice</span>
              )}
            </div>
          </Panel>
          {pinned ? (
            <Panel className={`flex items-center gap-5 px-6 py-4 ${fresh ? 'celebrate-item' : ''}`} testId="summary-item">
              <span className="pin-pop inline-block">
                <PinBadge week={lesson.week} accent={accent} size={96} testId="summary-pin" />
              </span>
              <div>
                <Label>{newItem ? 'New pin · ability earned' : 'Pin · ability earned'}</Label>
                <div className="text-[28px] font-bold text-ink" data-testid="summary-ability">
                  {p.ability}
                </div>
                <div className="text-[21px] text-ink-soft" data-testid="summary-items">
                  {itemsPhrase(lesson.week)}
                </div>
              </div>
            </Panel>
          ) : (
            <Panel className="flex items-center gap-5 p-6">
              <span className="flex h-16 w-16 items-center justify-center rounded-2xl" style={{ background: accent }}>
                <AbilityGlyph week={lesson.week} color="#0b1120" size={40} />
              </span>
              <div>
                <Label>{replay ? 'Ability (already earned)' : approved ? 'Ability earned' : 'Ability'}</Label>
                <div className="text-[28px] font-bold text-ink" data-testid="summary-ability">
                  {p.ability}
                </div>
              </div>
            </Panel>
          )}
        </div>
        {approved && progress && (
          <Panel className={`mt-4 flex items-center justify-between gap-6 px-7 py-4 ${fresh && (levelUp || stageUp) ? 'celebrate-level' : ''}`} testId="summary-level">
            <div className="text-[26px] text-ink">
              <b className="text-[30px]">Level {progress.level}</b>
              <span className="text-ink-soft"> · {progress.xp} XP · {progress.stageName}</span>
              {upgrades.length > 0 && (
                <div className="mt-1 text-[21px] text-ink-soft" data-testid="level-upgrades">
                  {upgrades.map((u) => `${u.polish.character} · ${u.polish.office.charAt(0).toLowerCase()}${u.polish.office.slice(1)} in the office`).join(' · ')}
                </div>
              )}
            </div>
            {(levelUp || stageUp) && (
              <div className="rounded-full px-5 py-2 text-[22px] font-bold text-[#0b1120]" style={{ background: accent }} data-testid="level-up">
                {stageUp ? `New stage: ${progress.stageName}` : `Level up! Level ${progress.level}`}
              </div>
            )}
          </Panel>
        )}
        {newSignatures.map((sig) => (
          <Panel key={sig.schoolId} className={`mt-4 flex items-center gap-5 px-7 py-3 ${fresh ? 'celebrate-level' : ''}`} testId="summary-signature">
            <SignatureBadge icon={sig.icon} size={52} />
            <div className="text-[24px] text-ink">
              <b>School complete · new signature item: {sig.name}</b>
              <span className="text-ink-soft"> · a patch on the sleeve</span>
            </div>
          </Panel>
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Overlays: hold-to-confirm progress and the 5-second undo
// ---------------------------------------------------------------------------
const HOLD_LABEL = { lock: 'Locking in…', reveal: 'Revealing the strongest move…', complete: 'Completing the lesson…' } as const;

function HoldMeter() {
  const hold = useLesson((s) => s.hold);
  const [now, setNow] = useState(() => performance.now());
  useEffect(() => {
    if (!hold) return;
    let raf = 0;
    const loop = () => {
      setNow(performance.now());
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [hold]);
  if (!hold) return null;
  const p = Math.min(1, (now - hold.since) / HOLD_MS);
  return (
    <div className="absolute bottom-6 left-1/2 w-[520px] -translate-x-1/2 rounded-full border border-white/20 bg-[#0b1120]/90 p-2" data-testid="hold-meter">
      <div className="relative h-11 overflow-hidden rounded-full bg-white/10">
        <div className="absolute inset-y-0 left-0 rounded-full bg-[#ffd27a]" style={{ width: `${p * 100}%` }} />
        <div className="absolute inset-0 flex items-center justify-center text-[20px] font-semibold text-ink mix-blend-difference">{HOLD_LABEL[hold.action]}</div>
      </div>
    </div>
  );
}

function UndoToast() {
  const lastLock = useLesson((s) => s.lastLock);
  const undo = useLesson((s) => s.undo);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!lastLock) return;
    const id = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(id);
  }, [lastLock]);
  if (!lastLock) return null;
  const left = UNDO_MS - (now - lastLock.at);
  if (left <= 0) return null;
  return (
    <div className="absolute bottom-6 left-1/2 flex -translate-x-1/2 items-center gap-5 rounded-full border border-white/20 bg-[#0b1120]/90 py-2 pl-7 pr-2 text-[22px] text-ink shadow-xl" data-testid="undo-toast">
      Locked in
      <button type="button" onClick={undo} className="focus-ring rounded-full bg-white/12 px-5 py-2 font-semibold hover:bg-white/20" data-testid="undo">
        Undo (U) · {Math.ceil(left / 1000)}
      </button>
    </div>
  );
}
