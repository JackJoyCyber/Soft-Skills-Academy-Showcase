// The audience window is only sent what the stage draws: no Facilitator Guide text, no private reasons.
import { describe, expect, it } from 'vitest';
import { LESSONS } from '../shared/generated/lessons';
import { snapshot } from '../src/audience/link';
import { useLesson } from '../src/lesson/store';

describe('audience window snapshots', () => {
  it('blank the guide fields and the bonus and adjustment reasons, and keep what the stage shows', () => {
    const lesson = LESSONS.find((l) => l.week === 1)!;
    useLesson.setState({
      lesson,
      awards: [
        { kind: 'bonus', xp: 10, traits: { empathy: 1 }, reason: 'The quiet member finally spoke up' },
        { kind: 'adjustment', xp: -5, traits: {}, reason: 'Counted twice by mistake' },
      ],
    } as never);
    const sent = JSON.stringify(snapshot());
    const guide = [lesson.teachingNotes, ...lesson.decisions.flatMap((d) => [...d.facilitatorPrompts, d.debriefGuidance, ...d.choices.flatMap((c) => [c.rationale, c.workplaceExample])])];
    for (const t of guide) expect(sent).not.toContain(JSON.stringify(t).slice(1, -1));
    expect(sent).not.toContain('quiet member');
    expect(sent).not.toContain('Counted twice');
    expect(sent).toContain(JSON.stringify(lesson.decisions[0].scenario).slice(1, -1));
    expect(sent).toContain('"xp":10');
    // The facilitator window's own lesson is untouched.
    expect(useLesson.getState().lesson!.teachingNotes).toBe(lesson.teachingNotes);
    expect(useLesson.getState().awards[0].reason).toBe('The quiet member finally spoke up');
  });
});
