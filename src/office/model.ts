// What each office destination shows for a team: completed, next up, open, or coming soon.
import type { WeekInfo } from '../../shared/schema';
import type { TeamProgressSummary } from '../../shared/types';

export type DestinationStatus = 'completed' | 'next' | 'open' | 'locked' | 'soon';

/** The week the team is heading to next: the lowest week not yet completed. */
export function nextWeek(weeks: WeekInfo[], progress: TeamProgressSummary | null): number | null {
  const done = new Set(progress?.completedWeeks ?? []);
  return weeks.map((w) => w.week).sort((a, b) => a - b).find((w) => !done.has(w)) ?? null;
}

/**
 * Lessons run in order: a published week can be played once every earlier published week is
 * completed, or when the facilitator has opened it early (the server applies the same rule).
 */
export function destinationStatus(week: WeekInfo, weeks: WeekInfo[], progress: TeamProgressSummary | null): DestinationStatus {
  if (progress?.completedWeeks.includes(week.week)) return 'completed';
  if (week.status !== 'published') return 'soon';
  // A week set aside to be retaken still counts as done for the order: it never locks later weeks.
  const done = new Set([...(progress?.completedWeeks ?? []), ...(progress?.retakenWeeks ?? [])]);
  const inOrder = weeks.every((w) => w.week >= week.week || w.status !== 'published' || done.has(w.week));
  if (inOrder) return nextWeek(weeks, progress) === week.week ? 'next' : 'open';
  return progress?.unlockedWeeks.includes(week.week) ? 'open' : 'locked';
}

export const STATUS_LABEL: Record<DestinationStatus, string> = {
  completed: 'Completed',
  next: 'Up next',
  open: 'Open',
  locked: 'Locked',
  soon: 'Coming soon',
};

/** Step through the weeks with wrap-around (arrow keys in the office). */
export function stepWeek(current: number | null, dir: 1 | -1, count = 8): number {
  if (current === null) return dir === 1 ? 1 : count;
  return ((current - 1 + dir + count) % count) + 1;
}
