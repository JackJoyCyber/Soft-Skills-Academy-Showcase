// Lesson rules shared by the content build, the server and the interface: the step sequence,
// token filling, scenario variants, growth per choice, the end-of-lesson proposal and the
// lesson check (errors block the build, warnings are printed).
import type { Choice, ChoiceKey, ContentBundle, Decision, Lesson, Progression, Rating, Trait } from './schema.js';
import { CHOICE_KEYS, REACTIONS, TRAITS } from './constants.js';
import { addTraits, traitPointsFor, type TraitMap } from './progression.js';

// ---------------------------------------------------------------------------
// Steps
// ---------------------------------------------------------------------------
export type DecisionPhase = 'present' | 'feedback' | 'debrief';
export type StepId = 'intro' | 'opening' | `${string}:${DecisionPhase}` | 'reflection' | 'takeaway' | 'summary';

/** Every screen of a lesson, in order. Resume stores the step id, so it survives reordering of nothing. */
export function lessonSteps(lesson: Lesson): StepId[] {
  const steps: StepId[] = ['intro', 'opening'];
  for (const d of lesson.decisions) steps.push(`${d.key}:present`, `${d.key}:feedback`, `${d.key}:debrief`);
  steps.push('reflection', 'takeaway', 'summary');
  return steps;
}

export function parseStep(step: string): { decisionKey: string | null; phase: DecisionPhase | null } {
  const m = /^(d[1-4]):(present|feedback|debrief)$/.exec(step);
  return m ? { decisionKey: m[1], phase: m[2] as DecisionPhase } : { decisionKey: null, phase: null };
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
const LIMITS = { scenario: 60, choice: 30, consequence: 50, reactionLine: 12, feedback: 40 } as const;
/** Choices in one decision may differ by at most this many words. */
export const MAX_CHOICE_SPREAD = 4;

export function checkLesson(lesson: Lesson, content: ContentBundle, fileWeek?: number): CheckReport {
  const errors: string[] = [];
  const warnings: string[] = [];
  const p = content.progression;
  const where = (d?: Decision, c?: Choice) => [d ? `Decision ${d.key.slice(1)}` : '', c ? `Choice ${c.key}` : ''].filter(Boolean).join(', ');
  const fit = (label: string, value: string, limit: number, at: string) => {
    const n = words(value);
    if (n > limit * 1.5) errors.push(`${at}: ${label} is ${n} words; it can't fit on screen (limit ${limit}, at most ${Math.floor(limit * 1.5)}).`);
    else if (n > limit) warnings.push(`${at}: ${label} is ${n} words (aim for ${limit} or fewer).`);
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
  if (lesson.minutes < 15 || lesson.minutes > 20) warnings.push(`Length is ${lesson.minutes} minutes (lessons usually run 15-20).`);
  if (new Set(lesson.focusTraits).size !== lesson.focusTraits.length) errors.push('Focus traits repeat.');

  // Decisions
  if (lesson.decisions.length !== 3) warnings.push(`The lesson has ${lesson.decisions.length} decisions (3 is the standard).`);
  lesson.decisions.forEach((d, i) => {
    if (d.key !== `d${i + 1}`) errors.push(`Decision ${i + 1} must have key "d${i + 1}" (found "${d.key}").`);
  });
  const coworkerIds = new Set(content.cast.coworkers.map((c) => c.id));
  const castCheck = (cast: { coworker: string }[], at: string) => {
    for (const m of cast) if (!coworkerIds.has(m.coworker)) errors.push(`${at}: unknown coworker "${m.coworker}".`);
  };
  castCheck(lesson.opening.cast, 'Opening scene');
  tokens('Opening scene', lesson.opening.text);

  const strongestPositions: number[] = [];
  const strongestLongest: boolean[] = [];
  for (const [di, d] of lesson.decisions.entries()) {
    const at = where(d);
    castCheck(d.cast, at);
    fit('the scenario', d.scenario, LIMITS.scenario, at);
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
      fit('the choice text', c.text, LIMITS.choice, cat);
      fit('the consequence', c.consequence, LIMITS.consequence, cat);
      fit('the reaction line', c.reactionLine, LIMITS.reactionLine, cat);
      for (const [label, value] of [
        ['"Gets right"', c.getsRight],
        ['"Overlooks"', c.overlooks],
        ['"Why another works better"', c.whyAnother],
        ['"Improve at work"', c.improve],
      ] as const)
        if (value) fit(label, value, LIMITS.feedback, cat);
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
  for (const [label, value] of [['Reflection', lesson.reflection], ['Takeaway', lesson.takeaway.headline], ...lesson.takeaway.points.map((t) => ['Takeaway point', t]), ...lesson.objectives.map((o) => ['Objective', o])] as const) tokens(label, value);
  tokens('Teaching notes', lesson.teachingNotes);
  return { errors, warnings };
}
