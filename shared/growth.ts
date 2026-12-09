// Visible growth (Stage 0.5): what each completed lesson adds to the character, and what each level adds
// to the character and to the office. Pure data and helpers, shared by the drawn character, the office, the
// lesson summary and the review sheets. Everything follows the team's current record: pins come from the
// abilities in the ledger (a retake voids them until the new run completes), level polish and office
// upgrades from the current XP. The behind look draws over the polish but never removes an item.
import type { WeekInfo } from './schema.js';

export interface LessonItems {
  /** The pin on the chest; its icon is the week's ability glyph (the office pennant's too). */
  pin: string;
  /** Objects that come with the pin, worn or carried from then on. */
  objects: string[];
}

export const LESSON_ITEMS: Record<number, LessonItems> = {
  1: { pin: 'Hourglass pin', objects: ['Wristwatch'] },
  2: { pin: 'Linked hands pin', objects: [] },
  3: { pin: 'Chess knight pin', objects: ['Pocket pen'] },
  4: { pin: 'Microphone pin', objects: ['Headset'] },
  5: { pin: 'Anchor pin', objects: [] },
  6: { pin: 'Balance scales pin', objects: [] },
  7: { pin: 'Star pin', objects: ['Pocket square'] },
  8: { pin: 'Rosette pin', objects: ['Gold team badge'] },
};

export interface LevelPolish {
  /** What changes on the character. */
  character: string;
  /** What appears in the office. */
  office: string;
}

/** Level 1 is the starting point; each level from 2 adds one touch to the character and one to the office. */
export const LEVEL_POLISH: Record<number, LevelPolish> = {
  2: { character: 'Tidier hair', office: 'Desk plant' },
  3: { character: 'Straighter posture', office: 'Second monitor' },
  4: { character: 'Brighter badge ribbon', office: 'Framed certificate' },
  5: { character: 'Polished shoes', office: 'Better chair' },
  6: { character: 'Confident stance', office: 'Wall board of team wins' },
  7: { character: 'Subtle glow', office: 'Trophy shelf' },
};

export const MAX_POLISH_LEVEL = 7;

/** The weeks whose ability is in the team's current record, in week order (one pin each). */
export function pinWeeks(weeks: Pick<WeekInfo, 'week' | 'ability'>[], abilities: readonly string[] | undefined): number[] {
  const have = new Set(abilities ?? []);
  return weeks.filter((w) => have.has(w.ability)).map((w) => w.week).sort((a, b) => a - b);
}

/** "Hourglass pin and a wristwatch" — the lesson's items in one phrase. */
export function itemsPhrase(week: number): string {
  const it = LESSON_ITEMS[week];
  if (!it) return '';
  const objs = it.objects.map((o) => `a ${o.charAt(0).toLowerCase()}${o.slice(1)}`);
  return objs.length ? `${it.pin} and ${objs.join(' and ')}` : it.pin;
}

/** Every level upgrade between two levels (exclusive of `from`, inclusive of `to`), lowest first. */
export function upgradesBetween(from: number, to: number): { level: number; polish: LevelPolish }[] {
  const out: { level: number; polish: LevelPolish }[] = [];
  for (let l = Math.max(2, from + 1); l <= Math.min(MAX_POLISH_LEVEL, to); l++) out.push({ level: l, polish: LEVEL_POLISH[l] });
  return out;
}

/** The weeks whose items a lesson completion just added (in the record now, not before). */
export function newPins(before: readonly number[], after: readonly number[]): number[] {
  const had = new Set(before);
  return after.filter((w) => !had.has(w));
}
