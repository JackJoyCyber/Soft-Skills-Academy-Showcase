// Presenter view only: the lesson's planned minutes per section and how the lesson runs against
// them. When the lesson falls behind, one press skips the optional slides still ahead (kept in
// this tab only: nothing about timing or skipping is sent to the server or recorded).
import { useLessonClock } from '../lesson/clock';
import { useLesson } from '../lesson/store';
import { useState } from 'react';
import { mmss, paceOf, planCore, planTotal, remainingOptional, SECTIONS, stepSegment, timingNotes, timingPlan, type PlanSegment } from '../../shared/lessons';
import type { Lesson } from '../../shared/schema';

const NONE: Record<string, number> = {};

/** Offer the skip once the lesson runs this far behind its plan. */
export const BEHIND_OFFER_MS = 60_000;

export const clockText = mmss;

export function TimingCard({ lesson }: { lesson: Lesson }) {
  const clock = useLessonClock();
  const attemptId = useLesson((s) => s.attempt?.id);
  const spent = clock.attemptId === attemptId ? clock.spent : NONE;
  const step = useLesson((s) => s.progress.step);
  const skipped = useLesson((s) => s.skipped);
  const skipOptional = useLesson((s) => s.skipOptional);
  const unskip = useLesson((s) => s.unskip);
  const [copied, setCopied] = useState<'yes' | 'no' | null>(null);

  const plan = timingPlan(lesson);
  const current = stepSegment(step);
  const pace = paceOf(plan, spent, current);
  const currentIndex = current ? plan.findIndex((p) => p.segment === current) : plan.length;
  const isSkipped = (p: PlanSegment) => p.steps.length > 0 && p.steps.every((x) => skipped.includes(x));
  const ahead = remainingOptional(lesson, step, skipped);
  const aheadSegments = plan.filter((p) => p.steps.some((x) => ahead.includes(x)));
  const saves = aheadSegments.reduce((n, p) => n + p.minutes, 0);
  const behind = pace.behind >= BEHIND_OFFER_MS;
  const paceLabel = Math.abs(pace.behind) < 15_000 ? 'on plan' : pace.behind > 0 ? `${clockText(pace.behind)} behind` : `${clockText(pace.behind)} ahead`;

  return (
    <div className="mt-4 rounded-xl border border-white/10 bg-white/[0.03] p-3 text-sm text-ink-soft" data-testid="timing-card" data-behind={behind ? 'yes' : 'no'}>
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-xs font-bold uppercase tracking-[0.1em] text-[#b4bdd0]">Timing</span>
        <span className="tabular-nums" data-testid="timing-total">
          <b className="text-ink">{clockText(pace.elapsed)}</b> of {planTotal(plan)}:00 planned ·{' '}
          <b className={pace.behind >= BEHIND_OFFER_MS ? 'text-[#ffb27a]' : 'text-ink'} data-testid="timing-pace">
            {paceLabel}
          </b>
        </span>
      </div>
      <table className="mt-2 w-full tabular-nums">
        <tbody>
          {SECTIONS.map((section) => {
            const parts = plan.filter((p) => p.section === section);
            const minutes = parts.reduce((n, p) => n + p.minutes, 0);
            const optional = parts.filter((p) => p.optional).reduce((n, p) => n + p.minutes, 0);
            const used = parts.reduce((n, p) => n + (spent[p.segment] ?? 0), 0);
            const idx = parts.map((p) => plan.indexOf(p));
            const now = idx.includes(currentIndex);
            const done = idx.every((i) => i < currentIndex);
            const allSkipped = parts.every(isSkipped);
            return (
              <tr key={section} className={now ? 'text-ink' : ''} data-testid={`timing-${section.toLowerCase()}`}>
                <td className="py-0.5">
                  {now ? '▶ ' : done ? '✓ ' : ' '}
                  {section}
                </td>
                <td className="py-0.5 text-right">
                  {minutes} min{optional ? <span className="text-ink-faint">{optional === minutes ? ', optional' : ` (${optional} min optional)`}</span> : null}
                </td>
                <td className="w-16 py-0.5 text-right">{allSkipped ? <span className="text-ink-faint">skipped</span> : used || now || done ? clockText(used) : ''}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="mt-1 text-xs text-ink-faint">Core content alone: {planCore(plan)} min.</p>
      {behind && ahead.length > 0 && (
        <div className="mt-2 rounded-lg border border-[#ffb27a]/60 bg-[#ffb27a]/10 p-2.5" data-testid="skip-offer">
          <p className="text-ink">
            Running {clockText(pace.behind)} behind. Skip the optional slides still ahead ({aheadSegments.map((p) => p.segment).join(', ')}) to save {saves} min?
          </p>
          <button type="button" className="focus-ring mt-2 w-full rounded-lg bg-[#ffb27a] px-3 py-2 text-sm font-semibold text-[#1a1004]" onClick={skipOptional} data-testid="skip-optional">
            Skip optional slides
          </button>
          <p className="mt-1 text-xs text-ink-faint">Only changes this lesson's running order in this window; nothing is recorded.</p>
        </div>
      )}
      <details className="mt-2" data-testid="timing-parts">
        <summary className="focus-ring cursor-pointer rounded text-xs font-semibold text-[#b4bdd0] hover:text-ink">Each part, and notes to copy</summary>
        <table className="mt-1 w-full text-xs tabular-nums">
          <tbody>
            {plan.map((p, i) => {
              const used = spent[p.segment] ?? 0;
              const over = used - p.minutes * 60_000;
              return (
                <tr key={p.segment} className={i === currentIndex ? 'text-ink' : ''} data-testid={`timing-part-${p.segment.toLowerCase().replace(/\s+/g, '-')}`}>
                  <td className="py-0.5">{p.segment}{p.optional ? <span className="text-ink-faint"> (optional)</span> : null}</td>
                  <td className="py-0.5 text-right">{p.minutes} min</td>
                  <td className="w-14 py-0.5 text-right">{isSkipped(p) ? <span className="text-ink-faint">skipped</span> : used ? clockText(used) : ''}</td>
                  <td className={`w-14 py-0.5 text-right ${over >= 15_000 ? 'text-[#ffb27a]' : 'text-ink-faint'}`}>
                    {used && !isSkipped(p) && (over >= 15_000 || (over <= -15_000 && i < currentIndex)) ? `${over > 0 ? '+' : '−'}${clockText(over)}` : ''}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap rounded-lg bg-black/30 p-2 text-[11px] leading-snug text-ink-soft select-all" data-testid="timing-notes">
          {timingNotes(lesson, spent, skipped)}
        </pre>
        <button
          type="button"
          className="focus-ring mt-1 rounded-lg border border-white/15 px-3 py-1.5 text-xs font-semibold text-ink hover:bg-white/5"
          data-testid="timing-copy"
          onClick={() => {
            if (!navigator.clipboard) return setCopied('no');
            navigator.clipboard.writeText(timingNotes(lesson, spent, skipped)).then(
              () => setCopied('yes'),
              () => setCopied('no'),
            );
          }}
        >
          Copy timing
        </button>
        <span className="ml-2 text-xs text-ink-faint" role="status" data-testid="timing-copied">
          {copied === 'yes' ? 'Copied.' : copied === 'no' ? 'Copy blocked here: select the notes above and copy them.' : ''}
        </span>
        <p className="mt-1 text-xs text-ink-faint">Only the lesson and its times; no team. Kept in this window, nothing is sent.</p>
      </details>
      {skipped.length > 0 && (
        <p className="mt-2 text-xs text-ink-faint" data-testid="skipped-note">
          Skipped: {plan.filter(isSkipped).map((p) => p.segment).join(', ')} ·{' '}
          <button type="button" className="focus-ring rounded underline hover:text-ink" onClick={unskip} data-testid="unskip">
            show them again
          </button>
        </p>
      )}
    </div>
  );
}
