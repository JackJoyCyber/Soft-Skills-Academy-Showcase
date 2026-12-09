// Lesson rules shared by the content build, the server and the interface: the step sequence,
// token filling, scenario variants, growth per choice, the end-of-lesson proposal and the
// lesson check (errors block the build, warnings are printed).
import type { Choice, ChoiceKey, ContentBundle, Decision, Lesson, Progression, Rating, Trait } from './schema.js';
import { CHOICE_KEYS, LEGACY_DECISIONS, REACTIONS, TRAITS } from './constants.js';
import { addTraits, traitPointsFor, type TraitMap } from './progression.js';

// ---------------------------------------------------------------------------
// Steps
// ---------------------------------------------------------------------------
export type DecisionPhase = 'present' | 'feedback' | 'debrief';
export type StepId = 'intro' | 'hook' | `teach:${number}` | 'model' | `${string}:${DecisionPhase}` | 'takeaway' | 'summary';

export { LEGACY_DECISIONS };

/**
 * The lesson as one run plays it: its first `count` decisions (null: LEGACY_DECISIONS) and the timing lines
 * that go with them. A lesson's decisions only ever grow at the end, so an older run's decisions are unchanged.
 */
export function lessonWithDecisions(lesson: Lesson, count: number | null | undefined): Lesson {
  const n = count ?? LEGACY_DECISIONS;
  if (n >= lesson.decisions.length) return lesson;
  const dropped = new Set(lesson.decisions.slice(n).map((_, i) => `Decision ${n + i + 1}`));
  return { ...lesson, decisions: lesson.decisions.slice(0, n), timing: lesson.timing.filter((t) => !dropped.has(t.segment)) };
}

/**
 * Every screen of a lesson, in order: title, Hook, Teach slides, Model, the decisions (Practice),
 * the Wrap (takeaway and commitment) and the summary. `skipped` leaves out optional slides the
 * facilitator chose to skip (kept in this browser only). Resume stores the step id.
 */
export function lessonSteps(lesson: Lesson, skipped: readonly string[] = []): StepId[] {
  const steps: StepId[] = ['intro', 'hook'];
  lesson.teach.forEach((_, i) => steps.push(`teach:${i + 1}`));
  steps.push('model');
  for (const d of lesson.decisions) steps.push(`${d.key}:present`, `${d.key}:feedback`, `${d.key}:debrief`);
  steps.push('takeaway', 'summary');
  return skipped.length ? steps.filter((s) => !skipped.includes(s)) : steps;
}

/**
 * The steps a redo walks through: each question being answered again (present, feedback, debrief),
 * then the summary. Used instead of the full lesson while a completed lesson is open for a redo.
 */
export function redoSteps(lesson: Lesson, keys: readonly string[]): StepId[] {
  const steps: StepId[] = [];
  // A redo is a quick catch-up: each question and what its answer led to (no debrief), then the summary.
  for (const d of lesson.decisions) if (keys.includes(d.key)) steps.push(`${d.key}:present`, `${d.key}:feedback`);
  steps.push('summary');
  return steps;
}

/** In a redo, where Next goes from `step`: from a question to what its answer led to, then on to the next
 *  question still waiting for an answer, and to the summary once none waits (answered ones are not walked again). */
export function redoNext(lesson: Lesson, keys: readonly string[], step: string, answered: readonly string[]): StepId {
  const { decisionKey, phase } = parseStep(step);
  if (phase === 'present' && decisionKey && answered.includes(decisionKey)) return `${decisionKey}:feedback` as StepId;
  const waiting = lesson.decisions.find((d) => keys.includes(d.key) && !answered.includes(d.key));
  return waiting ? (`${waiting.key}:present` as StepId) : 'summary';
}

/** The steps to move through: the redo's when a completed lesson is open for one, else the lesson's. */
export function pathSteps(lesson: Lesson, redo: readonly string[] | null | undefined, skipped: readonly string[] = []): StepId[] {
  return redo?.length ? redoSteps(lesson, redo) : lessonSteps(lesson, skipped);
}

export function parseStep(step: string): { decisionKey: string | null; phase: DecisionPhase | null } {
  const m = /^(d[1-4]):(present|feedback|debrief)$/.exec(step);
  return m ? { decisionKey: m[1], phase: m[2] as DecisionPhase } : { decisionKey: null, phase: null };
}

/** The Teach slide a step shows (0-based), or -1. */
export function teachIndex(step: string): number {
  const m = /^teach:(\d)$/.exec(step);
  return m ? Number(m[1]) - 1 : -1;
}

/** A saved step from an older lesson layout, mapped onto this one (opening → hook, reflection → takeaway). */
export function normalizeStep(lesson: Lesson, step: string): StepId {
  const steps = lessonSteps(lesson);
  if (steps.includes(step as StepId)) return step as StepId;
  if (step === 'opening') return 'hook';
  if (step === 'reflection') return 'takeaway';
  return 'intro';
}

// ---------------------------------------------------------------------------
// Timing: the plan per section, and how far ahead or behind the lesson runs
// ---------------------------------------------------------------------------
export type Section = 'Hook' | 'Teach' | 'Model' | 'Practice' | 'Wrap';
export const SECTIONS: Section[] = ['Hook', 'Teach', 'Model', 'Practice', 'Wrap'];

export interface PlanSegment {
  /** The timing-plan line: "Hook", "Teach 1", "Model", "Decision 2", "Wrap". */
  segment: string;
  section: Section;
  minutes: number;
  optional: boolean;
  steps: StepId[];
}

/** The timing lines a lesson must have, in order. */
export function timingSegments(lesson: Lesson): string[] {
  return ['Hook', ...lesson.teach.map((_, i) => `Teach ${i + 1}`), 'Model', ...lesson.decisions.map((_, i) => `Decision ${i + 1}`), 'Wrap'];
}

/** The segment a step counts toward (null for the summary, which is after the lesson). */
export function stepSegment(step: string): string | null {
  if (step === 'intro' || step === 'hook') return 'Hook';
  const t = teachIndex(step);
  if (t >= 0) return `Teach ${t + 1}`;
  if (step === 'model') return 'Model';
  const { decisionKey } = parseStep(step);
  if (decisionKey) return `Decision ${decisionKey.slice(1)}`;
  if (step === 'takeaway') return 'Wrap';
  return null;
}

export function timingPlan(lesson: Lesson): PlanSegment[] {
  const minutes = new Map(lesson.timing.map((t) => [t.segment, t.minutes]));
  const steps = lessonSteps(lesson);
  return timingSegments(lesson).map((segment) => {
    const t = /^Teach (\d)$/.exec(segment);
    const section: Section = segment === 'Hook' ? 'Hook' : t ? 'Teach' : segment === 'Model' ? 'Model' : segment === 'Wrap' ? 'Wrap' : 'Practice';
    const optional = t ? !lesson.teach[Number(t[1]) - 1].core : segment === 'Model' ? !lesson.model.core : false;
    return { segment, section, minutes: minutes.get(segment) ?? 0, optional, steps: steps.filter((s) => stepSegment(s) === segment) };
  });
}

export const planTotal = (plan: PlanSegment[]) => plan.reduce((n, s) => n + s.minutes, 0);
export const planCore = (plan: PlanSegment[]) => plan.reduce((n, s) => n + (s.optional ? 0 : s.minutes), 0);

/** Optional slides after the current step that are not yet skipped. */
export function remainingOptional(lesson: Lesson, step: string, skipped: readonly string[]): StepId[] {
  const all = lessonSteps(lesson);
  const at = all.indexOf(step as StepId);
  const optional = timingPlan(lesson)
    .filter((s) => s.optional)
    .flatMap((s) => s.steps);
  return all.filter((s, i) => i > at && optional.includes(s) && !skipped.includes(s));
}

export interface Pace {
  /** Time spent in the lesson so far (ms). */
  elapsed: number;
  /** Positive: behind the plan by this much (ms); negative: ahead. */
  behind: number;
}

/**
 * How the lesson runs against its plan. Every segment already passed counts its real time against its
 * planned minutes (a skipped one saves its minutes); the current segment only counts once it overruns.
 */
export function paceOf(plan: PlanSegment[], spent: Record<string, number>, current: string | null): Pace {
  const elapsed = Object.values(spent).reduce((n, v) => n + v, 0);
  const at = current ? plan.findIndex((s) => s.segment === current) : plan.length;
  let behind = 0;
  plan.forEach((s, i) => {
    const used = spent[s.segment] ?? 0;
    const planned = s.minutes * 60_000;
    if (i < at) behind += used - planned;
    else if (i === at) behind += Math.max(0, used - planned);
  });
  return { elapsed, behind };
}

/** Minutes and seconds, "3:05", of a duration in ms (sign dropped). */
export const mmss = (ms: number) => {
  const s = Math.round(Math.abs(ms) / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/**
 * Plain-text timing notes for one run of a lesson, part by part against the plan, for the facilitator to
 * copy and keep (or paste into a chat when tuning the lesson). Only the lesson and the times: no team.
 */
export function timingNotes(lesson: Lesson, spent: Record<string, number>, skipped: readonly string[] = []): string {
  const plan = timingPlan(lesson);
  const used = Object.values(spent).reduce((n, v) => n + v, 0);
  const planned = planTotal(plan) * 60_000;
  const diff = used - planned;
  const isSkipped = (p: PlanSegment) => p.steps.length > 0 && p.steps.every((s) => skipped.includes(s));
  // Under the plan only means something once every part has been reached.
  const finished = plan.every((p) => isSkipped(p) || spent[p.segment]);
  const note = Math.abs(diff) < 15_000 ? '' : diff > 0 ? ` (${mmss(diff)} over)` : finished ? ` (${mmss(diff)} under)` : ' (lesson not finished)';
  const lines = [`Week ${lesson.week} · ${lesson.title} · timing`, `Total: ${mmss(used)} used of ${planTotal(plan)} min planned${note}`];
  const width = Math.max(...plan.map((p) => p.segment.length));
  for (const p of plan) {
    const head = `${p.segment.padEnd(width)}  ${String(p.minutes).padStart(3)} min${p.optional ? ' (optional)' : ''}`;
    const t = spent[p.segment];
    if (isSkipped(p)) lines.push(`${head}  skipped`);
    else if (!t) lines.push(`${head}  not reached`);
    else {
      const d = t - p.minutes * 60_000;
      lines.push(`${head}  ${mmss(t)}${Math.abs(d) < 15_000 ? '' : ` (${d > 0 ? '+' : '−'}${mmss(d)})`}`);
    }
  }
  return lines.join('\n');
}

// ---------------------------------------------------------------------------
// Tokens: [Name], [Team], [they]/[They], [them]/[Them], [their]/[Their]
// ---------------------------------------------------------------------------
export interface TokenTeam {
  teamName: string;
  characterName: string;
  pronouns: { subject: string; object: string; possessive: string };
}
export const TOKEN_RE = /\[(Name|Team|they|They|them|Them|their|Their)\]/g;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function fillTokens(text: string, team: TokenTeam): string {
  return text.replace(TOKEN_RE, (_, t: string) => {
    switch (t) {
      case 'Name':
        return team.characterName;
      case 'Team':
        return team.teamName;
      case 'they':
        return team.pronouns.subject;
      case 'They':
        return cap(team.pronouns.subject);
      case 'them':
        return team.pronouns.object;
      case 'Them':
        return cap(team.pronouns.object);
      case 'their':
        return team.pronouns.possessive;
      default:
        return cap(team.pronouns.possessive);
    }
  });
}

/** Typographic quotes for display: "x" becomes “x”, and it's becomes it’s. */
export function smartQuotes(text: string): string {
  return text
    .replace(/"([^"]*)"/g, '\u201c$1\u201d')
    .replace(/(\w)'(\w)/g, '$1\u2019$2')
    .replace(/(^|[\s(])'/g, '$1\u2018')
    .replace(/'/g, '\u2019');
}

// ---------------------------------------------------------------------------
// Decisions, variants and growth
// ---------------------------------------------------------------------------
export type Picks = Partial<Record<string, ChoiceKey>>;

export function findDecision(lesson: Lesson, key: string): Decision | undefined {
  return lesson.decisions.find((d) => d.key === key);
}
export function findChoice(decision: Decision, key: string): Choice | undefined {
  return decision.choices.find((c) => c.key === key);
}
export function strongestChoice(decision: Decision): Choice {
  return decision.choices.find((c) => c.rating === 'strongest')!;
}

/** The variants that apply, given the choices locked in earlier decisions. */
export function activeVariants(decision: Decision, picks: Picks) {
  return decision.variants.filter((v) => {
    const pick = picks[v.after];
    return !!pick && v.choices.includes(pick);
  });
}

/** Scenario text with any matching variant added (tokens not yet filled). */
export function scenarioText(decision: Decision, picks: Picks): string {
  return [decision.scenario, ...activeVariants(decision, picks).map((v) => v.text)].join(' ');
}

export interface ChoiceGrowth {
  rating: Rating;
  xp: number;
  traits: TraitMap;
}

export function choiceGrowth(p: Progression, choice: Choice): ChoiceGrowth {
  return {
    rating: choice.rating,
    xp: choice.xp ?? p.ratings[choice.rating].xp,
    traits: traitPointsFor(p, choice.rating, choice.traits),
  };
}

export interface LessonProposal {
  decisions: { key: string; title: string; choiceKey: ChoiceKey; rating: Rating; xp: number; traits: TraitMap }[];
  completionXp: number;
  focusTraits: TraitMap;
  ability: string;
  xp: number;
  traits: TraitMap;
}

/** Proposed growth for a finished lesson (Revision 3 §6): locked decisions + completion bonus + focus traits. */
export function proposeLesson(p: Progression, lesson: Lesson, picks: Picks): LessonProposal {
  const decisions: LessonProposal['decisions'] = [];
  for (const d of lesson.decisions) {
    const key = picks[d.key];
    const choice = key ? findChoice(d, key) : undefined;
    if (!choice) continue;
    const g = choiceGrowth(p, choice);
    decisions.push({ key: d.key, title: d.title, choiceKey: choice.key, rating: g.rating, xp: g.xp, traits: g.traits });
  }
  const focusTraits: TraitMap = {};
  for (const t of lesson.focusTraits) focusTraits[t] = p.focusTraitBonus;
  let traits: TraitMap = {};
  for (const d of decisions) traits = addTraits(traits, d.traits);
  traits = addTraits(traits, focusTraits);
  const xp = decisions.reduce((s, d) => s + d.xp, 0) + p.completionXp;
  return { decisions, completionXp: p.completionXp, focusTraits, ability: lesson.ability, xp, traits };
}

/** Short fingerprint of one lesson, printed on the guide and shown in Facilitator Mode. */
export function lessonFingerprint(lesson: Lesson): string {
  // FNV-1a over the canonical JSON: small, stable and the same in the browser and on the server.
  const json = JSON.stringify(lesson);
  let h = 0x811c9dc5;
  for (let i = 0; i < json.length; i++) {
    h ^= json.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

// ---------------------------------------------------------------------------
// Lesson check (Revision 2 §10.3, with the Revision 3 trait rule)
// ---------------------------------------------------------------------------
export interface CheckReport {
  errors: string[];
  warnings: string[];
}

const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;
/**
 * On-stage word limits: a slide shared over Jitsi has to read at a glance. Going over is an error,
 * so a lesson that would crowd the stage never builds.
 */
export const STAGE_LIMITS = {
  objective: 25,
  hookText: 70,
  hookQuestion: 20,
  teachHeadline: 8,
  teachPoint: 10,
  modelTitle: 10,
  modelLine: 25,
  modelNote: 6,
  modelTotal: 100,
  scenario: 60,
  scenarioWithVariant: 90,
  discussion: 20,
  choice: 30,
  consequence: 50,
  reactionLine: 12,
  feedback: 40,
  debrief: 22,
  takeawayHeadline: 22,
  takeawayPoint: 16,
  commitment: 22,
} as const;
/** A lesson runs 22-25 minutes; its core content (no optional slides) fits 22. */
export const LESSON_MINUTES = { min: 22, max: 25, core: 22 } as const;
/** Every lesson has four decisions (2026-12-09; lessons completed earlier keep their three: LEGACY_DECISIONS). */
export const DECISIONS_PER_LESSON = 4;
/** Practice plans about this many minutes per decision (4 × 3.5 = 14). */
export const PRACTICE_MINUTES_EACH = 3.5;
/** Choices in one decision may differ by at most this many words. */
export const MAX_CHOICE_SPREAD = 4;

export function checkLesson(lesson: Lesson, content: ContentBundle, fileWeek?: number): CheckReport {
  const errors: string[] = [];
  const warnings: string[] = [];
  const p = content.progression;
  const where = (d?: Decision, c?: Choice) => [d ? `Decision ${d.key.slice(1)}` : '', c ? `Choice ${c.key}` : ''].filter(Boolean).join(', ');
  const fit = (label: string, value: string, limit: number, at: string) => {
    const n = words(value);
    if (n > limit) errors.push(`${at}: ${label} is ${n} words; on stage it can be at most ${limit}.`);
  };
  const tokens = (label: string, value: string) => {
    if (/<[a-z/!][^>]*>/i.test(value)) errors.push(`${label}: HTML isn't allowed.`);
    for (const m of value.matchAll(/\[([^\]]*)\]/g)) {
      if (!/^(Name|Team|they|They|them|Them|their|Their)$/.test(m[1])) errors.push(`${label}: unknown token [${m[1]}]. Use [Name], [Team], [they], [them] or [their].`);
    }
  };

  // Header
  const week = content.curriculum.weeks.find((w) => w.week === lesson.week);
  if (fileWeek !== undefined && fileWeek !== lesson.week) errors.push(`The file is for week ${fileWeek} but the lesson says week ${lesson.week}.`);
  if (!week) errors.push(`Week ${lesson.week} isn't in the curriculum.`);
  else {
    if (week.skill !== lesson.skill) errors.push(`Skill "${lesson.skill}" doesn't match the curriculum ("${week.skill}").`);
    if (week.ability !== lesson.ability) errors.push(`Ability "${lesson.ability}" doesn't match the curriculum ("${week.ability}").`);
  }
  // Timing: one line per section, in order; 22-25 minutes in all, core content alone in 22.
  const want = timingSegments(lesson);
  const have = lesson.timing.map((t) => t.segment);
  if (have.join('|') !== want.join('|')) errors.push(`Timing plan: list ${want.join(', ')} in that order (found ${have.join(', ') || 'nothing'}).`);
  else {
    const plan = timingPlan(lesson);
    const total = planTotal(plan);
    const core = planCore(plan);
    if (total < LESSON_MINUTES.min || total > LESSON_MINUTES.max) errors.push(`Timing plan: the lesson runs ${total} minutes; it must run ${LESSON_MINUTES.min}-${LESSON_MINUTES.max}.`);
    if (core > LESSON_MINUTES.core) errors.push(`Timing plan: core content alone runs ${core} minutes; mark slides optional until it fits ${LESSON_MINUTES.core}.`);
    if (lesson.minutes !== total) errors.push(`The header says ${lesson.minutes} minutes but the timing plan adds up to ${total}.`);
    const practice = plan.filter((p) => p.section === 'Practice').reduce((n, p) => n + p.minutes, 0);
    if (practice < PRACTICE_MINUTES_EACH * lesson.decisions.length) warnings.push(`Timing plan: Practice has ${practice} minutes for ${lesson.decisions.length} decisions (about ${PRACTICE_MINUTES_EACH} each).`);
  }
  if (!lesson.teach.some((t) => t.core)) errors.push('At least one Teach slide must be core.');
  if (new Set(lesson.focusTraits).size !== lesson.focusTraits.length) errors.push('Focus traits repeat.');

  // Decisions
  if (lesson.decisions.length !== DECISIONS_PER_LESSON) errors.push(`The lesson has ${lesson.decisions.length} decisions; every lesson has ${DECISIONS_PER_LESSON}.`);
  lesson.decisions.forEach((d, i) => {
    if (d.key !== `d${i + 1}`) errors.push(`Decision ${i + 1} must have key "d${i + 1}" (found "${d.key}").`);
  });
  const coworkerIds = new Set(content.cast.coworkers.map((c) => c.id));
  const castCheck = (cast: { coworker: string }[], at: string) => {
    for (const m of cast) if (!coworkerIds.has(m.coworker)) errors.push(`${at}: unknown coworker "${m.coworker}".`);
  };
  // Hook, Teach, Model: on-stage text fits; scripts use the same tokens.
  castCheck(lesson.hook.cast, 'Hook');
  fit('the scene', lesson.hook.text, STAGE_LIMITS.hookText, 'Hook');
  fit('the question', lesson.hook.question, STAGE_LIMITS.hookQuestion, 'Hook');
  for (const [label, value] of [['scene', lesson.hook.text], ['question', lesson.hook.question], ['script', lesson.hook.script.say], ['script', lesson.hook.script.listenFor]] as const) tokens(`Hook, ${label}`, value);
  lesson.teach.forEach((t, i) => {
    const at = `Teach ${i + 1}`;
    fit('the headline', t.headline, STAGE_LIMITS.teachHeadline, at);
    t.points.forEach((pt, k) => fit(`point ${k + 1}`, pt, STAGE_LIMITS.teachPoint, at));
    for (const value of [t.headline, ...t.points, t.script.talk, t.script.example, t.script.check]) tokens(at, value);
  });
  const m = lesson.model;
  fit('the title', m.title, STAGE_LIMITS.modelTitle, 'Model');
  m.lines.forEach((l, i) => {
    fit(`line ${i + 1}`, l.text, STAGE_LIMITS.modelLine, 'Model');
    if (l.note) fit(`the note on line ${i + 1}`, l.note, STAGE_LIMITS.modelNote, 'Model');
    if (m.format === 'call' && !l.speaker) errors.push(`Model, line ${i + 1}: every line of a call starts with who is speaking ("Client: …").`);
  });
  const modelWords = m.lines.reduce((n, l) => n + words(l.text) + (l.note ? words(l.note) : 0), 0);
  if (modelWords > STAGE_LIMITS.modelTotal) errors.push(`Model: the example and its notes are ${modelWords} words; on stage they can be at most ${STAGE_LIMITS.modelTotal}.`);
  if (!m.lines.some((l) => l.note)) errors.push('Model: add at least one note that points out what good looks like.');
  for (const value of [m.title, ...m.lines.flatMap((l) => [l.speaker ?? '', l.text, l.note ?? '']), m.script.setup, m.script.read, ...m.script.pointOut]) tokens('Model', value);
  lesson.objectives.forEach((o, i) => fit(`objective ${i + 1}`, o, STAGE_LIMITS.objective, 'Objectives'));

  const strongestPositions: number[] = [];
  const strongestLongest: boolean[] = [];
  for (const [di, d] of lesson.decisions.entries()) {
    const at = where(d);
    castCheck(d.cast, at);
    fit('the scenario', d.scenario, STAGE_LIMITS.scenario, at);
    const longestVariant = Math.max(0, ...d.variants.map((v) => words(v.text)));
    if (words(d.scenario) + longestVariant > STAGE_LIMITS.scenarioWithVariant) errors.push(`${at}: the scenario with its variant is ${words(d.scenario) + longestVariant} words; on stage it can be at most ${STAGE_LIMITS.scenarioWithVariant}.`);
    fit('the discussion prompt', d.discussion, STAGE_LIMITS.discussion, at);
    fit('the debrief prompt', d.debrief, STAGE_LIMITS.debrief, at);
    for (const [label, value] of [
      ['Scenario', d.scenario],
      ['Discussion prompt', d.discussion],
      ['Debrief prompt', d.debrief],
      ['Debrief guidance', d.debriefGuidance],
      ...d.facilitatorPrompts.map((f) => ['Facilitator prompt', f]),
    ] as const)
      tokens(`${at}, ${label}`, value);

    const keys = d.choices.map((c) => c.key);
    if (new Set(keys).size !== keys.length) errors.push(`${at}: choice letters repeat.`);
    keys.forEach((k, i) => {
      if (k !== CHOICE_KEYS[i]) errors.push(`${at}: choices must be lettered A, B, C${keys.length === 4 ? ', D' : ''} in order.`);
    });
    const ratings = d.choices.map((c) => c.rating);
    const strongest = ratings.filter((r) => r === 'strongest').length;
    if (strongest !== 1) errors.push(`${at}: needs exactly one strongest move (found ${strongest}).`);
    if (!ratings.includes('almost')) errors.push(`${at}: needs at least one "almost there" choice.`);
    const sPos = d.choices.findIndex((c) => c.rating === 'strongest');
    if (sPos >= 0) strongestPositions.push(sPos);

    for (const v of d.variants) {
      const earlier = lesson.decisions.slice(0, di).find((e) => e.key === v.after);
      if (!earlier) errors.push(`${at}: a variant refers to "${v.after}", which isn't an earlier decision.`);
      else for (const k of v.choices) if (!earlier.choices.some((c) => c.key === k)) errors.push(`${at}: a variant refers to choice ${k}, which ${v.after} doesn't have.`);
      tokens(`${at}, Variant`, v.text);
    }

    const lengths = d.choices.map((c) => words(c.text));
    for (const c of d.choices) {
      const cat = where(d, c);
      if (c.rating !== 'strongest') {
        if (!c.overlooks) errors.push(`${cat}: "Overlooks" is missing.`);
        if (!c.whyAnother) errors.push(`${cat}: "Why another works better" is missing.`);
      }
      if (!REACTIONS.includes(c.reaction)) errors.push(`${cat}: unknown reaction "${c.reaction}".`);
      const pattern = p.ratings[c.rating].pattern;
      if (c.traits.length > pattern.length) errors.push(`${cat}: a ${p.ratings[c.rating].label} choice may list at most ${pattern.length} trait(s); it lists ${c.traits.length}.`);
      if (new Set(c.traits).size !== c.traits.length) errors.push(`${cat}: traits repeat.`);
      for (const t of c.traits) if (!TRAITS.includes(t as Trait)) errors.push(`${cat}: unknown trait "${t}".`);
      fit('the choice text', c.text, STAGE_LIMITS.choice, cat);
      fit('the consequence', c.consequence, STAGE_LIMITS.consequence, cat);
      fit('the reaction line', c.reactionLine, STAGE_LIMITS.reactionLine, cat);
      for (const [label, value] of [
        ['"Gets right"', c.getsRight],
        ['"Overlooks"', c.overlooks],
        ['"Why another works better"', c.whyAnother],
        ['"Improve at work"', c.improve],
      ] as const)
        if (value) fit(label, value, STAGE_LIMITS.feedback, cat);
      for (const [label, value] of Object.entries(c)) if (typeof value === 'string') tokens(`${cat}, ${label}`, value);
    }
    // Fairness: every choice in a decision is about the same length, so length never hints at the answer.
    const shortest = Math.min(...lengths);
    const longest = Math.max(...lengths);
    if (longest - shortest > MAX_CHOICE_SPREAD) {
      errors.push(
        `${at}: the choices must be about the same length (at most ${MAX_CHOICE_SPREAD} words apart); they run from ${shortest} to ${longest} words (${d.choices.map((c, i) => `${c.key} ${lengths[i]}`).join(', ')}).`,
      );
    }
    const sIdx = d.choices.findIndex((c) => c.rating === 'strongest');
    if (sIdx >= 0) strongestLongest.push(lengths.every((n, i) => i === sIdx || n < lengths[sIdx]));
  }
  if (strongestLongest.length > 1 && strongestLongest.every(Boolean)) {
    warnings.push('The strongest move is the single longest choice in every decision; make another choice the longest somewhere.');
  }
  if (strongestPositions.length > 1 && new Set(strongestPositions).size === 1) {
    warnings.push(`The strongest move is choice ${CHOICE_KEYS[strongestPositions[0]]} in every decision; vary its position.`);
  }
  // With four decisions the strongest letter moves around: no letter is the strongest move more than twice.
  for (const pos of new Set(strongestPositions)) {
    const n = strongestPositions.filter((x) => x === pos).length;
    if (n > 2) errors.push(`The strongest move is choice ${CHOICE_KEYS[pos]} in ${n} decisions; vary its letter (at most twice).`);
  }
  // Wrap and practice card
  fit('the takeaway', lesson.takeaway.headline, STAGE_LIMITS.takeawayHeadline, 'Wrap');
  lesson.takeaway.points.forEach((pt, i) => fit(`takeaway point ${i + 1}`, pt, STAGE_LIMITS.takeawayPoint, 'Wrap'));
  fit('the commitment prompt', lesson.wrap.commitment, STAGE_LIMITS.commitment, 'Wrap');
  for (const [label, value] of [
    ['Wrap, commitment', lesson.wrap.commitment],
    ['Wrap, script', lesson.wrap.script.say],
    ['Wrap, script', lesson.wrap.script.round],
    ['Wrap, script', lesson.wrap.script.card],
    ['Takeaway', lesson.takeaway.headline],
    ...lesson.takeaway.points.map((t) => ['Takeaway point', t]),
    ...lesson.objectives.map((o) => ['Objective', o]),
  ] as const)
    tokens(label, value);
  const card = lesson.practiceCard;
  if (card.format === 'role-play' && card.roles.length < 2) errors.push('Practice card: a role-play needs at least two roles.');
  if (card.format === 'rewrite' && !card.draft) errors.push('Practice card: a rewrite needs the draft to rewrite.');
  for (const value of [card.title, card.source, card.setup, card.draft, ...card.roles.flatMap((r) => [r.who, r.brief]), ...card.steps, ...card.checklist]) tokens('Practice card', value);
  const cardWords = words([card.setup, card.draft, ...card.roles.map((r) => r.brief), ...card.steps, ...card.checklist].join(' '));
  if (cardWords > 380) errors.push(`Practice card: ${cardWords} words won't print on one page (at most 380).`);
  return { errors, warnings };
}

// ---------------------------------------------------------------------------
// What a completed lesson earned, and how far a correction may move it (shown above the correction form;
// the server checks the same limits). Pure: the server passes the lesson's ledger rows.
// ---------------------------------------------------------------------------
export interface LedgerRowLite {
  id: string;
  kind: string;
  xp: number;
  traits: TraitMap;
}

export interface LessonEarnings {
  /** XP the lesson counts now, by where it came from (voided rows left out). */
  xp: { decisions: number; completion: number; recovery: number; bonus: number; corrections: number; total: number };
  /** Trait points the lesson counts now. */
  traits: TraitMap;
  /** A correction keeps the lesson's totals between 0 and these. */
  max: { xp: number; traits: TraitMap };
  /** How the maximum XP is made up, for the form. */
  maxParts: { decisions: number; perDecision: number; completion: number; recovery: number; bonusRoom: number };
  /** For each trait the lesson can score: where its points come from ("Decision 1 +3", "completion +1"). */
  scoring: { trait: Trait; from: string[] }[];
}

export function lessonEarnings(p: Progression, lesson: Lesson, rows: LedgerRowLite[], voided: ReadonlySet<string>): LessonEarnings {
  const live = rows.filter((r) => r.kind !== 'void' && !voided.has(r.id));
  const sum = (kinds: string[]) => live.filter((r) => kinds.includes(r.kind)).reduce((s, r) => s + r.xp, 0);
  const xp = {
    decisions: sum(['decision']),
    completion: sum(['completion', 'focus', 'ability']),
    recovery: sum(['recovery']),
    bonus: sum(['bonus', 'adjustment']),
    corrections: sum(['correction']),
    total: 0,
  };
  xp.total = xp.decisions + xp.completion + xp.recovery + xp.bonus + xp.corrections;
  let traits: TraitMap = {};
  for (const r of live) traits = addTraits(traits, r.traits);

  const from = new Map<Trait, string[]>();
  let maxTraits: TraitMap = {};
  const strongestXp = p.ratings.strongest.xp;
  for (const [i, d] of lesson.decisions.entries()) {
    const best = d.choices.find((c) => c.rating === 'strongest');
    if (!best) continue;
    const g = choiceGrowth(p, best);
    for (const [t, v] of Object.entries(g.traits) as [Trait, number][]) {
      if (!v) continue;
      from.set(t, [...(from.get(t) ?? []), `Decision ${i + 1} +${v}`]);
    }
    maxTraits = addTraits(maxTraits, g.traits);
  }
  for (const t of lesson.focusTraits) {
    from.set(t, [...(from.get(t) ?? []), `completion +${p.focusTraitBonus}`]);
    maxTraits = addTraits(maxTraits, { [t]: p.focusTraitBonus });
  }
  const bonusRoom = p.bonus.maxTraitPoints;
  const max: TraitMap = {};
  for (const t of TRAITS) max[t] = (maxTraits[t] ?? 0) + bonusRoom;
  const maxParts = { decisions: lesson.decisions.length, perDecision: strongestXp, completion: p.completionXp, recovery: Math.max(0, xp.recovery), bonusRoom: p.bonus.maxXp };
  return {
    xp,
    traits,
    max: { xp: maxParts.decisions * maxParts.perDecision + maxParts.completion + maxParts.recovery + maxParts.bonusRoom, traits: max },
    maxParts,
    scoring: TRAITS.filter((t) => from.has(t)).map((t) => ({ trait: t, from: from.get(t)! })),
  };
}

const traitName = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/** A correction to a lesson keeps its XP and each trait between 0 and the lesson's maximum. */
export function checkLessonCorrection(e: LessonEarnings, change: { xp: number; traits: TraitMap }): string | null {
  // Only a change that moves a total further out of range is refused (a lesson corrected before this
  // limit existed can still be brought back toward it).
  const xp = e.xp.total + change.xp;
  if ((xp < 0 && change.xp < 0) || (xp > e.max.xp && change.xp > 0)) {
    const m = e.maxParts;
    return `This lesson would count ${xp} XP. A lesson stays between 0 and ${e.max.xp} XP (${m.decisions} decisions × ${m.perDecision}, completion ${m.completion}${m.recovery ? `, recovery ${m.recovery}` : ''}, bonus room ${m.bonusRoom}).`;
  }
  for (const [t, v] of Object.entries(change.traits) as [Trait, number][]) {
    if (!v) continue;
    const now = (e.traits[t] ?? 0) + v;
    const top = e.max.traits[t] ?? 0;
    if ((now < 0 && v < 0) || (now > top && v > 0)) return `${traitName(t)} would count ${now} from this lesson. It stays between 0 and ${top} here.`;
  }
  return null;
}
