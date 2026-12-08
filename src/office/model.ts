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

/** Something waiting in a week: questions to answer again (a completed lesson) or the lesson set to be retaken. */
export type WeekFlag = { kind: 'redo'; count: number } | { kind: 'retake' };

export function weekFlag(week: number, progress: TeamProgressSummary | null): WeekFlag | null {
  const count = progress?.redoQuestions?.[week] ?? (progress?.redoWeeks.includes(week) ? 1 : 0);
  if (count > 0 && progress?.completedWeeks.includes(week)) return { kind: 'redo', count };
  if (progress?.retakenWeeks.includes(week) && !progress.completedWeeks.includes(week)) return { kind: 'retake' };
  return null;
}

/** The status line under a week in the index: "Completed · 1 to answer again", "Retake · up next". */
export function statusLine(status: DestinationStatus, flag: WeekFlag | null): string {
  if (flag?.kind === 'redo') return `${STATUS_LABEL[status]} · ${flag.count} to answer again`;
  if (flag?.kind === 'retake') return `Retake · ${STATUS_LABEL[status].toLowerCase()}`;
  return STATUS_LABEL[status];
}

/** For the team card: "Week 1: 1 answer to redo", "Week 3: set to retake". */
export function flagLines(progress: TeamProgressSummary | null): string[] {
  if (!progress) return [];
  const weeks = [...new Set([...progress.redoWeeks, ...progress.retakenWeeks])].sort((a, b) => a - b);
  return weeks.flatMap((w) => {
    const f = weekFlag(w, progress);
    if (!f) return [];
    return f.kind === 'redo' ? [`Week ${w}: ${f.count} ${f.count === 1 ? 'answer' : 'answers'} to redo`] : [`Week ${w}: set to retake`];
  });
}

/** Step through the weeks with wrap-around (arrow keys in the office). */
export function stepWeek(current: number | null, dir: 1 | -1, count = 8): number {
  if (current === null) return dir === 1 ? 1 : count;
  return ((current - 1 + dir + count) % count) + 1;
}
