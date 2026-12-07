// The audience window is only sent what the stage draws: no Facilitator Guide text, no private reasons.
import { describe, expect, it } from 'vitest';
import { LESSONS } from '../shared/generated/lessons';
import { snapshot } from '../src/audience/link';
import { useLesson } from '../src/lesson/store';

describe('audience window snapshots', () => {
  it('blank the guide fields, every script, the practice card and the bonus and adjustment reasons, and keep what the stage shows', () => {
    const lesson = LESSONS.find((l) => l.week === 1)!;
    useLesson.setState({
      lesson,
      awards: [
        { kind: 'bonus', xp: 10, traits: { empathy: 1 }, reason: 'The quiet member finally spoke up' },
        { kind: 'adjustment', xp: -5, traits: {}, reason: 'Counted twice by mistake' },
      ],
    } as never);
    const sent = JSON.stringify(snapshot());
    const card = lesson.practiceCard;
    const scripts = [
      lesson.hook.script.say,
      lesson.hook.script.listenFor,
      ...lesson.teach.flatMap((t) => [t.script.talk, t.script.example, t.script.check]),
      lesson.model.script.setup,
      lesson.model.script.read,
      ...lesson.model.script.pointOut,
      lesson.wrap.script.say,
      lesson.wrap.script.round,
      lesson.wrap.script.card,
    ];
    const practice = [card.title, card.setup, card.source, card.draft, ...card.roles.flatMap((r) => [r.who, r.brief]), ...card.steps, ...card.checklist].filter((x) => x.length > 6);
    const guide = [...scripts, ...practice, ...lesson.timing.map((t) => `"segment":"${t.segment}"`), ...lesson.decisions.flatMap((d) => [...d.facilitatorPrompts, d.debriefGuidance, ...d.choices.flatMap((c) => [c.rationale, c.workplaceExample])])];
    expect(scripts.every((x) => x.length > 20)).toBe(true);
    for (const t of guide) expect(sent).not.toContain(JSON.stringify(t).slice(1, -1));
    expect(sent).not.toContain('quiet member');
    expect(sent).not.toContain('Counted twice');
    expect(sent).toContain(JSON.stringify(lesson.decisions[0].scenario).slice(1, -1));
    // What the stage shows is still there: the hook, the teach slides, the model and the commitment.
    for (const shown of [lesson.hook.question, lesson.teach[0].headline, lesson.teach[1].points[0], lesson.model.lines[1].text, lesson.wrap.commitment]) expect(sent).toContain(JSON.stringify(shown).slice(1, -1));
    expect(sent).toContain('"xp":10');
    // The facilitator window's own lesson is untouched.
    expect(useLesson.getState().lesson!.teach[0].script.talk).toBe(lesson.teach[0].script.talk);
    expect(useLesson.getState().lesson!.practiceCard.checklist).toEqual(lesson.practiceCard.checklist);
    expect(useLesson.getState().awards[0].reason).toBe('The quiet member finally spoke up');
  });
});
