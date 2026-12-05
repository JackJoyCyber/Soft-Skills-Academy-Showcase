import { describe, expect, it } from 'vitest';
import { CONTENT } from '../shared/generated/content.js';
import { LESSONS } from '../shared/generated/lessons.js';
import { MAX_CHOICE_SPREAD, checkLesson, fillTokens, lessonSteps, proposeLesson, scenarioText, strongestChoice } from '../shared/lessons.js';
import type { Lesson } from '../shared/schema.js';

const week1 = LESSONS.find((l) => l.week === 1)!;
const clone = (): Lesson => JSON.parse(JSON.stringify(week1));
const team = { teamName: 'Team Harbor', characterName: 'Avery', pronouns: { subject: 'she', object: 'her', possessive: 'her' } };

describe('Week 2 content', () => {
  const week2 = LESSONS.find((l) => l.week === 2)!;

  it('is published and passes the lesson check with no warnings', () => {
    expect(week2).toMatchObject({ status: 'published', title: 'The Rainy Saturday', ability: 'Connector', focusTraits: ['empathy', 'communication', 'composure'] });
    expect(checkLesson(week2, CONTENT, 2)).toEqual({ errors: [], warnings: [] });
    expect(CONTENT.curriculum.weeks[1].status).toBe('published');
  });

  it('moves the strongest move to a different letter in each decision, never the same pattern as Week 1', () => {
    const letters = (l: Lesson) => l.decisions.map((d) => strongestChoice(d).key).join('');
    expect(letters(week2)).toBe('CAD');
    expect(letters(week2)).not.toBe(letters(week1));
  });

  it("shows Dana's mood in Decision 2 according to Decision 1", () => {
    const d2 = week2.decisions[1];
    for (const k of ['A', 'C'] as const) expect(scenarioText(d2, { d1: k })).toContain('thumbs-up');
    for (const k of ['B', 'D'] as const) expect(scenarioText(d2, { d1: k })).toContain('short all morning');
  });

  it('ranges from 20 to 110 XP like every lesson (only strongest moves earn)', () => {
    const pick = (r: string) => Object.fromEntries(week2.decisions.map((d) => [d.key, d.choices.find((c) => c.rating === r)!.key]));
    expect(proposeLesson(CONTENT.progression, week2, pick('backfires')).xp).toBe(20);
    expect(proposeLesson(CONTENT.progression, week2, pick('strongest')).xp).toBe(110);
  });
});

describe('Week 1 content', () => {
  it('is published, passes the lesson check, and the office shows it as open', () => {
    expect(week1.status).toBe('published');
    expect(checkLesson(week1, CONTENT, 1)).toEqual({ errors: [], warnings: [] });
    expect(CONTENT.curriculum.weeks[0].status).toBe('published');
    expect(CONTENT.curriculum.weeks.slice(2).every((w) => w.status === 'coming_soon')).toBe(true);
  });

  it('has three decisions with one strongest move each, in a different position every time', () => {
    expect(week1.decisions).toHaveLength(3);
    const positions = week1.decisions.map((d) => d.choices.indexOf(strongestChoice(d)));
    expect(new Set(positions).size).toBe(3);
  });

  it('scores the worked example (strongest, almost there, strongest) as 80 XP: only strongest moves earn', () => {
    // Revision 3 lists the strongest move as A; on screen the choices are re-ordered, so
    // its "A, B, A" is B, A, C here.
    const picks = { d1: 'B', d2: 'A', d3: 'C' } as const;
    expect(week1.decisions[0].choices[1].rating).toBe('strongest');
    expect(week1.decisions[1].choices[0].rating).toBe('almost');
    expect(week1.decisions[2].choices[2].rating).toBe('strongest');
    const p = proposeLesson(CONTENT.progression, week1, picks);
    expect(p.xp).toBe(30 + 0 + 30 + 20);
    expect(p.traits).toEqual({ prioritization: 5, communication: 5, composure: 2, judgment: 1 });
  });

  it('ranges from 20 to 110 XP', () => {
    const pick = (r: string) => Object.fromEntries(week1.decisions.map((d) => [d.key, d.choices.find((c) => c.rating === r)!.key]));
    expect(proposeLesson(CONTENT.progression, week1, pick('backfires')).xp).toBe(20);
    expect(proposeLesson(CONTENT.progression, week1, pick('almost')).xp).toBe(20);
    expect(proposeLesson(CONTENT.progression, week1, pick('strongest')).xp).toBe(110);
  });

  it('adds the Decision 2 variant only after the matching Decision 1 choices', () => {
    const d2 = week1.decisions[1];
    expect(scenarioText(d2, { d1: 'B' })).not.toContain('emailed again');
    expect(scenarioText(d2, { d1: 'A' })).toContain('emailed again'); // "clear the small things first"
    expect(scenarioText(d2, { d1: 'C' })).toContain('emailed again'); // "re-sort the queue by urgency"
  });

  it('fills team tokens', () => {
    expect(fillTokens('[Name] of [Team]: [They] said [their] plan suits [them].', team)).toBe('Avery of Team Harbor: She said her plan suits her.');
    expect(fillTokens(week1.opening.text, team)).toMatch(/^Monday, 8:52 a\.m\. Avery unlocks the studio/);
  });

  it('lists every screen in order', () => {
    const steps = lessonSteps(week1);
    expect(steps[0]).toBe('intro');
    expect(steps).toContain('d2:feedback');
    expect(steps.slice(-3)).toEqual(['reflection', 'takeaway', 'summary']);
    expect(steps).toHaveLength(2 + 9 + 3);
  });
});

describe('lesson check', () => {
  const errors = (l: Lesson) => checkLesson(l, CONTENT, 1).errors.join('\n');

  it('reports a missing "Overlooks" with its location', () => {
    const l = clone();
    delete l.decisions[1].choices[2].overlooks;
    expect(errors(l)).toContain('Decision 2, Choice C: "Overlooks" is missing.');
  });

  it('requires exactly one strongest move and an almost-there choice', () => {
    const l = clone();
    l.decisions[0].choices[0].rating = 'strongest';
    l.decisions[0].choices[3].rating = 'partly';
    expect(errors(l)).toContain('Decision 1: needs exactly one strongest move (found 2).');
    expect(errors(l)).toContain('Decision 1: needs at least one "almost there" choice.');
  });

  it('enforces the trait pattern for each rating', () => {
    const l = clone();
    l.decisions[0].choices[2].traits = ['communication', 'empathy']; // backfires allows one
    expect(errors(l)).toContain('Decision 1, Choice C: a Backfires, here\'s why choice may list at most 1 trait(s); it lists 2.');
  });

  it('rejects unknown tokens, HTML, bad variants, unknown coworkers and curriculum mismatches', () => {
    const l = clone();
    l.decisions[0].scenario = 'Hi [Employee] <b>now</b>';
    l.decisions[1].variants = [{ after: 'd3', choices: ['A'], text: 'x' }];
    l.decisions[2].cast = [{ coworker: 'zoe', pose: 'conversation' }];
    l.ability = 'Clockwatcher';
    const e = errors(l);
    expect(e).toContain('unknown token [Employee]');
    expect(e).toContain("HTML isn't allowed");
    expect(e).toContain('a variant refers to "d3", which isn\'t an earlier decision');
    expect(e).toContain('unknown coworker "zoe"');
    expect(e).toContain('Ability "Clockwatcher" doesn\'t match the curriculum');
  });

  it('stops text that cannot fit on screen and warns when the strongest move is always in one place', () => {
    const l = clone();
    l.decisions[0].choices[0].text = Array(50).fill('word').join(' ');
    for (const d of l.decisions) {
      const s = strongestChoice(d);
      const first = d.choices[0];
      [s.rating, first.rating] = [first.rating, s.rating];
    }
    const r = checkLesson(l, CONTENT, 1);
    expect(r.errors.join('\n')).toContain("Decision 1, Choice A: the choice text is 50 words; it can't fit on screen");
    expect(r.warnings.join('\n')).toContain('The strongest move is choice A in every decision');
  });

  it('requires the choices in a decision to be about the same length', () => {
    for (const d of week1.decisions) {
      const n = d.choices.map((c) => c.text.trim().split(/\s+/).length);
      expect(Math.max(...n) - Math.min(...n)).toBeLessThanOrEqual(MAX_CHOICE_SPREAD);
    }
    const l = clone();
    l.decisions[1].choices[2].text = 'Decline the call.';
    expect(errors(l)).toContain('Decision 2: the choices must be about the same length (at most 4 words apart); they run from 3 to 26 words');
  });

  it('warns when the strongest move is always the longest choice', () => {
    const l = clone();
    for (const d of l.decisions) strongestChoice(d).text += ' Then check in again.';
    expect(checkLesson(l, CONTENT, 1).warnings.join('\n')).toContain('the single longest choice in every decision');
  });
});
