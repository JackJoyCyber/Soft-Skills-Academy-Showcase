// Pure progression rules shared by server and interface (see content/progression.json).
import type { Progression, Rating, Trait } from './schema.js';
import { TRAITS } from './constants.js';

export type TraitMap = Partial<Record<Trait, number>>;

export interface LedgerEvent {
  id: string;
  kind: 'decision' | 'completion' | 'focus' | 'ability' | 'bonus' | 'adjustment' | 'recovery' | 'correction' | 'void';
  xp: number;
  traits: TraitMap;
  ability: string | null;
  refEventId: string | null;
}

export interface ProgressTotals {
  xp: number;
  traits: Record<Trait, number>;
  abilities: string[];
}

export function traitPointsFor(p: Progression, rating: Rating, demonstrated: Trait[]): TraitMap {
  const pattern = p.ratings[rating].pattern;
  if (demonstrated.length > pattern.length) {
    throw new Error(`A ${rating} choice may list at most ${pattern.length} trait(s)`);
  }
  const out: TraitMap = {};
  if (p.ratings[rating].earns === false) return out; // only the strongest move earns points
  demonstrated.forEach((t, i) => {
    out[t] = (out[t] ?? 0) + pattern[i];
  });
  return out;
}

export function addTraits(a: TraitMap, b: TraitMap): TraitMap {
  const out: TraitMap = { ...a };
  for (const [k, v] of Object.entries(b) as [Trait, number][]) out[k] = (out[k] ?? 0) + v;
  return out;
}

/** Totals from the add-only ledger. Events targeted by a void event are excluded. */
export function totalsFromLedger(p: Progression, events: LedgerEvent[]): ProgressTotals {
  const voided = new Set(events.filter((e) => e.kind === 'void' && e.refEventId).map((e) => e.refEventId as string));
  let xp = 0;
  let delta: TraitMap = {};
  const abilities: string[] = [];
  for (const e of events) {
    if (e.kind === 'void' || voided.has(e.id)) continue;
    xp += e.xp;
    delta = addTraits(delta, e.traits);
    if (e.kind === 'ability' && e.ability && !abilities.includes(e.ability)) abilities.push(e.ability);
  }
  const traits = {} as Record<Trait, number>;
  for (const t of TRAITS) {
    traits[t] = Math.max(0, Math.min(p.traitMax, p.traitStart + (delta[t] ?? 0)));
  }
  return { xp: Math.max(0, xp), traits, abilities };
}

export function levelForXp(p: Progression, xp: number) {
  let level = 1;
  for (let i = 0; i < p.levels.length; i++) if (xp >= p.levels[i]) level = i + 1;
  const currentFloor = p.levels[level - 1];
  const nextAt = level < p.levels.length ? p.levels[level] : null;
  return { level, currentFloor, nextAt };
}

export function stageForCompleted(p: Progression, lessonsCompleted: number) {
  let current = p.stages[0];
  for (const s of p.stages) if (lessonsCompleted >= s.lessonsCompleted) current = s;
  return current;
}

// ---------------------------------------------------------------------------
// Growth and setbacks. Every decision is a hit (the strongest move) or a
// miss (anything else). A hit is one development step; a miss earns nothing (never negative) and
// pulls the character's look down. After a miss, `tierStreak` hits in a row win back one missed
// step; `paceStreak` hits in a row win back every step still missing, so the team is back on pace
// for the fully developed character. Steps never go past par (the number of decisions answered):
// if the first bump already put the team back on par, the longer streak brings nothing more.
// Until the team is back on pace the character looks clearly different from where it should be:
// one stage lower, plus the mess level from `messFor` (rough right after a miss, then less messy as
// the team catches up).
// ---------------------------------------------------------------------------
export type Outcome = 'hit' | 'miss';

export interface Development {
  /** Decisions answered. */
  par: number;
  hits: number;
  /** Missed steps won back by streaks. */
  recovered: number;
  /** hits + recovered (never more than par). */
  steps: number;
  /** par - steps. */
  behind: number;
  /** Hits in a row since the last miss (or since the start). */
  streak: number;
  /** The last answer was a miss: the character looks rough until the next hit. */
  rough: boolean;
  /** Behind the point path (behind > 0): the character shows one stage lower. */
  setback: boolean;
  /** What the last answer did. */
  last: 'hit' | 'miss' | 'tier-back' | 'on-pace' | null;
}

export function developmentFrom(p: Progression, outcomes: readonly Outcome[]): Development {
  const { tierStreak, paceStreak } = p.recovery;
  const d: Development = { par: 0, hits: 0, recovered: 0, steps: 0, behind: 0, streak: 0, rough: false, setback: false, last: null };
  for (const o of outcomes) {
    d.par++;
    if (o === 'miss') {
      d.streak = 0;
      d.rough = true;
      d.setback = true;
      d.last = 'miss';
    } else {
      d.hits++;
      d.streak++;
      d.rough = false;
      d.last = 'hit';
      const behind = d.par - d.hits - d.recovered;
      if (d.streak === tierStreak) {
        if (behind > 0) {
          d.recovered++;
          d.last = 'tier-back';
        }
      } else if (d.streak === paceStreak && behind > 0) {
        d.recovered += behind;
        d.last = 'on-pace';
      }
    }
    d.steps = d.hits + d.recovered;
    d.behind = d.par - d.steps;
    d.setback = d.behind > 0;
  }
  return d;
}

/**
 * How far the look is from where it should be: 3 right after a miss (the full rough look),
 * 2 two or more steps behind, 1 one step behind, 0 on pace.
 */
export function messFor(dev: Development): 0 | 1 | 2 | 3 {
  if (dev.rough) return 3;
  if (dev.behind >= 2) return 2;
  return dev.behind === 1 ? 1 : 0;
}

/**
 * The stage the character shows. It follows the approved lessons while the team is on pace; while
 * it is behind (a missed step not yet won back) it shows one stage lower, never below the first,
 * so the fully developed character needs every missed step won back. `mess` adds the rough look.
 */
/**
 * `behindLook` is the school's falling-behind setting (Academy Stage 2): off, the character always shows the
 * stage it earned and never looks behind (the steps and recovery XP are counted all the same).
 */
export function lookFor(p: Progression, outcomes: readonly Outcome[], lessonsApproved: number, behindLook = true) {
  return lookForStage(p, outcomes, stageForCompleted(p, lessonsApproved).stage, behindLook);
}

/** `lookFor` from the stage earned (Academy Stage 3: overall progress, `earnedStageFor` in shared/academy.ts). */
export function lookForStage(p: Progression, outcomes: readonly Outcome[], earnedStage: number, behindLook = true) {
  const dev = developmentFrom(p, outcomes);
  const i = Math.max(0, p.stages.findIndex((s) => s.stage === earnedStage));
  const earned = p.stages[i];
  const shown = behindLook && dev.behind > 0 && i > 0 ? p.stages[i - 1] : earned;
  const mess = behindLook ? messFor(dev) : 0;
  return { dev, stage: shown.stage, stageName: shown.name, earnedStage: earned.stage, mess, rough: mess > 0 };
}

/** Steps won back by streaks when `added` follows `before` (what an approval adds as recovery). */
export function recoveredBy(p: Progression, before: readonly Outcome[], added: readonly Outcome[]): number {
  return Math.max(0, developmentFrom(p, [...before, ...added]).recovered - developmentFrom(p, before).recovered);
}

// ---------------------------------------------------------------------------
// Facilitator approval (Revision 3 §6): bonus and adjustment limits, and the ledger entries
// an approval writes. Shared, so the panel can check a value before the server does.
// ---------------------------------------------------------------------------
export type AwardKind = 'bonus' | 'adjustment';

export interface Award {
  xp: number;
  traits: TraitMap;
  reason: string;
}

export const REASON_MIN = 3;
export const REASON_MAX = 300;

export function isEmptyAward(a: Award | null | undefined): boolean {
  return !a || (a.xp === 0 && Object.values(a.traits).every((v) => !v));
}

/** Returns a plain-language problem with a bonus or an adjustment, or null if it is allowed. */
export function checkAward(p: Progression, kind: AwardKind, a: Award): string | null {
  const name = kind === 'bonus' ? 'The bonus' : 'The adjustment';
  if (!Number.isInteger(a.xp)) return `${name} XP must be a whole number.`;
  for (const [k, v] of Object.entries(a.traits)) {
    if (!TRAITS.includes(k as Trait)) return `Unknown trait "${k}".`;
    if (!Number.isInteger(v)) return `${name} trait points must be whole numbers.`;
  }
  const values = Object.values(a.traits) as number[];
  if (kind === 'bonus') {
    if (a.xp < 0 || a.xp > p.bonus.maxXp) return `The bonus is 0 to ${p.bonus.maxXp} XP.`;
    if (values.some((v) => v < 0)) return 'A bonus only adds trait points.';
    if (values.reduce((s, v) => s + v, 0) > p.bonus.maxTraitPoints) return `A bonus adds at most ${p.bonus.maxTraitPoints} trait points in total.`;
  } else {
    const lim = p.adjustmentLimits;
    if (Math.abs(a.xp) > lim.xp) return `The adjustment is at most ±${lim.xp} XP.`;
    if (values.some((v) => Math.abs(v) > lim.traitPerLesson)) return `The adjustment is at most ±${lim.traitPerLesson} for each trait.`;
  }
  if (isEmptyAward(a)) return `${name} changes nothing.`;
  const reason = a.reason.trim();
  if (reason.length < REASON_MIN) return `${name} needs a reason.`;
  if (reason.length > REASON_MAX) return `Keep the reason under ${REASON_MAX} characters.`;
  return null;
}

export interface ApprovalEntry {
  kind: LedgerEvent['kind'];
  xp: number;
  traits: TraitMap;
  ability: string | null;
  reason: string | null;
  decisionId: string | null;
}

/**
 * The ledger entries an approval writes. An original lesson earns its locked decisions (only the
 * strongest moves carry XP and trait points), the completion XP, the focus-trait bonus, the ability
 * and any steps won back by a streak after a miss (`recoveredSteps`); a replay is practice and earns
 * only an optional bonus.
 */
export function approvalEntries(
  p: Progression,
  lesson: { focusTraits: readonly string[]; ability: string },
  kind: 'original' | 'replay',
  decisions: { id: string; xp: number; traits: TraitMap; rating?: string }[],
  bonus: Award | null,
  adjustment: Award | null,
  recoveredSteps = 0,
): ApprovalEntry[] {
  const out: ApprovalEntry[] = [];
  const entry = (e: Partial<ApprovalEntry> & { kind: ApprovalEntry['kind'] }) =>
    out.push({ xp: 0, traits: {}, ability: null, reason: null, decisionId: null, ...e });
  if (kind === 'original') {
    for (const d of decisions) {
      // Only an earning rating pays out, even if the snapshot was taken under older scoring.
      const earns = !d.rating || p.ratings[d.rating as keyof Progression['ratings']]?.earns !== false;
      entry({ kind: 'decision', xp: earns ? d.xp : 0, traits: earns ? d.traits : {}, decisionId: d.id });
    }
    entry({ kind: 'completion', xp: p.completionXp });
    const focus: TraitMap = {};
    for (const t of lesson.focusTraits) focus[t as Trait] = p.focusTraitBonus;
    entry({ kind: 'focus', traits: focus });
    entry({ kind: 'ability', ability: lesson.ability });
    if (recoveredSteps > 0) entry({ kind: 'recovery', xp: recoveredSteps * p.recovery.xpPerStep });
  }
  if (!isEmptyAward(bonus)) entry({ kind: 'bonus', xp: bonus!.xp, traits: clean(bonus!.traits), reason: bonus!.reason.trim() });
  if (kind === 'original' && !isEmptyAward(adjustment)) entry({ kind: 'adjustment', xp: adjustment!.xp, traits: clean(adjustment!.traits), reason: adjustment!.reason.trim() });
  return out;
}

function clean(t: TraitMap): TraitMap {
  return Object.fromEntries(Object.entries(t).filter(([, v]) => v)) as TraitMap;
}

/** XP and trait totals of a list of entries (for "this lesson added …"). */
export function sumEntries(entries: { xp: number; traits: TraitMap }[]) {
  return entries.reduce((acc, e) => ({ xp: acc.xp + e.xp, traits: addTraits(acc.traits, e.traits) }), { xp: 0, traits: {} as TraitMap });
}

/** A facilitator correction: its own kind since 009; before that an adjustment with no lesson. */
export const isCorrection = (e: { kind: string; attempt_id: string | null }) => e.kind === 'correction' || (e.kind === 'adjustment' && e.attempt_id === null);
